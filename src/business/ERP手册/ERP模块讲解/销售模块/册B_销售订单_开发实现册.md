# 销售订单 · 开发实现册

SDM004_SalesOrder

![销售模块功能菜单](../../ERP模块菜单图片/销售模块.png)

![销售模块业务流程图](../../流程图/销售模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《销售订单 · 业务与设计册》与《全局精髓与模块关联册》。

**源码坐标**：
- 业务逻辑 `Business\SDM\SDM004_SalesOrder\SDM004_SalesOrder.Business\SDM004_SalesOrderBusiness.cs`（3,323行，无独立Actions子目录，全部生命周期动作内嵌在这一个文件里）
- Controller `Business\SDM\SDM004_SalesOrder\SDM004_SalesOrder.Services\Facade\SDM004_SalesOrderController.cs`
- 实体 `ZURU_ERP.Base\ZURU_ERP.Base.BusinessModel\Sales\SalesOrder\SDM004_SalesOrder.cs`（主表）/ `SDM004_SalesOrder_Item.cs`（明细）

## 1 数据实体与表结构

### 1.1 一个先要澄清的疑点：仓库里有两份同名实体类

`ZURU_ERP.Base\ZURU_ERP.Base.BusinessModel\Sales\SalesOrder\SDM004_SalesOrder.cs`（命名空间`SDM004_SalesOrder`）和`ZURU_ERP.Base\ZURU_ERP.Base.BusinessModel\PPM\WorkOrder\SDM004_SalesOrder.cs`（命名空间`PPM001_WorkOrder`）——两个类同名，都标注`[SugarTable("T_SDD_Sales_Master", "ZURU_ERP")]`，映射的是**同一张物理表**，不是"哪个对哪个错"的问题。

区别：`Sales/SalesOrder`版本112个字段（含`fPlantID`工厂ID、`fShipType`出货类型两个`IsIgnore`计算字段），`PPM/WorkOrder`版本110个字段（恰好少这两个，且这两个在两边都标了`IsIgnore=true`，本身就不落库）——也就是说，**两份类在真实持久化的字段上完全一致**，PPM版本只是少了两个非持久化的便捷计算字段。

真相是：`SDM004_SalesOrderBusiness.cs`本身使用`Sales/SalesOrder`命名空间下的`SDM004_SalesOrder`/`SDM004_SalesOrder_Item`作为CRUD的核心实体（`IBusiness<SDM004_SalesOrderDTO>`，`SDM004_SalesOrderDTO`定义在`SDM004_SalesOrder.Model`项目里）；`PPM/WorkOrder`下的这份复制品，是给PPM生产模块（`PPM001_WorkOrderMulti`、`PPM002_OutWorkOrder`、`PPM003_WOConsumption`、`PPM013_WorkIssue`等十余个业务文件都在`using PPM001_WorkOrder;`）读取销售订单字段用的——目的是让生产模块不需要对`SDM004_SalesOrder.Model`项目建立工程依赖，就能直接查`T_SDD_Sales_Master`表拿字段。这是"跨模块只读访问、不想加项目引用"时的一种常见但有代价的手法：代价是两份类必须手动保持字段同步，一旦`Sales/SalesOrder`那边新增字段，`PPM/WorkOrder`那边不会自动跟进，除非有人记得同步复制。

**本册字段速查表以`Sales/SalesOrder`命名空间下的版本为唯一权威来源**，`PPM/WorkOrder`版本不再单独展开。

### 1.2 主表 T_SDD_Sales_Master 字段速查（附录见第9章，此处只列管控组）

| 字段组 | 关键字段 |
|--------|----------|
| 标识与组织 | fSalesOrderID/fSalesOrderNo/fDate/fVersionNo/fSaTypCode/fBukrs |
| 客户 | fCustID(隐含)/fCustCode/fCustName/fARCode/fSalerID/fRecCust/fCustAddr/fContact |
| 信用预收 | fRemainCredit/fPrePayAmt/fARAmount/fDepositRate/fSaleCredit/fOverdueAmt |
| 毛利 | fTotalProfitAmt/fProfitRate/fIsNegProfit |
| 折扣金额（三币九组） | fHeadDisRate + 原币/本币/第二本币各自的含税/未税/税额/折扣/折后五金额 |
| 来源抛转 | fSourceNo/fSoSrcType/fPoOrderNo/fIsTransfer/fTranStatus/fTargetNo/fToAccountID |
| 状态审计 | fStatusCode/fCommitCode/fCloseCode + 五组人员时间戳 |

## 2 生命周期与源码深读

### 2.1 Add（L80-133）

【伪代码提炼，逐字源码见L80-133】
```
Add(entity)
  entity.Mst.fBukrs为空 → 抛异常"公司代号不能为空"
  CheckBeforeOperate(Add) 不通过 → 返回失败
  明细行：fCloseCode=0、fClose="未结案"、fBukrs=主表fBukrs
  HandleCore(entity) 不通过 → 返回失败
  fTranStatus默认10、fPoOrderNo默认空串、fSoSrcType默认"10"、fIsImport默认false
  _businessBase.Add(entity) 不通过 → 返回失败
  SetCustCredit(entity) 不通过 → 返回失败
  返回成功
```

### 2.2 信用额度组件 SetCustCredit（L149-165）

调用点：Add（L126）、Update（L508附近，同样重算——修改订单同样会重算信用占用，不是只在新增时算一次）；删除时另有独立的释放路径（按来源单号回补，方法名见2.4）。

```csharp
private async Task<ApiResult> SetCustCredit(SDM004_SalesOrderDTO entity)
{
    var model = entity.Mst;
    var creditCalc = new CustCreditCalculator();
    ApiResult apiResult = await creditCalc.UseCredit(new CreditUseRequest
    {
        fAmount = model?.fTotalFinalAmt ?? 0,      // 折后总额（本币）
        fBukrs = model?.fBukrs ?? 0,
        fCustCode = model?.fCustCode,
        fSourceNo = model?.fSalesOrderNo,
        fIsNoOrder = false,
        fCurrCode = model?.fCurrCode,
        fSrcType = CreditSrcType.SaleOrder
    });
    return apiResult;
}
```

源码方法头注释原文（L136-146）：

```
设置当前客户的信用额度
4.6.已使用额度处理
4.6.1相关字段及条件：
   客户表T_Pub_Cust：启用信用额度fIsCredit = 1
        客户信用额度表T_Pub_Cust_Credit： 额度不包含订单fIsNoOrder = 0
4.6.2.更新客户信用额度表T_Pub_Cust_Credit：
        fUseCredit 已使用额度(本币)= fUseCredit已使用额度(本币) + 折后总额(本币) fTotalFinalAmt
        fRemainCredit  剩余信用额度(本币) = fRemainCredit剩余信用额度(本币)  - 折后总额(本币) fTotalFinalAmt
4.6.3.检查是否超额度：
   fRemainCredit 剩余信用额度(本币) >= 0
```

组件`CustCreditCalculator`位于`ZURU_ERP.Base.BusinessCommon.Sales.CustCredit`命名空间下，信用占用是跨模块能力，销售订单只是调用方之一（应收模块等也复用同一套账）。**开发约束**：任何需要改信用占用逻辑的需求，必须改组件内部，禁止在某个单据的Business文件里绕过组件直接更新额度表，否则会造成多模块口径分裂。

### 2.3 HandleCore：取价、计算、校验的核心链（L545-655）

【伪代码提炼，逐字源码见L545-655】
```
HandleCore(entity)
  PrepareCust(entity)                                     // 补全客户信息
  saleType = GetSalesOrderType(fSaTypCode)
  SetPriceByPriceLibrary(saleType, model, items)  L560     // 见2.4，不通过则返回失败
  currPrecision = 币别精度（默认2）
  ReCalExchangeRate(model)                                 // 重算汇率
  遍历每个明细行：
    CheckProd 物料未维护销售资料 → 失败"物料:{code} 没维护销售资料无法使用!"
    CalAmount 计算含税/未税/折扣/折后金额
    fProfitAmt = 折后金额 - 参考成本×数量；fIsNegProfit = fProfitAmt<0
    fPlanMode：取物料计划属性，项目类订单强制改MTP，"ITH"降级为MTS      // 见2.5
    fQtyPrecision = 取数量精度
  CalTotalAmount 汇总主表金额；model.fIsNegProfit = 主表毛利<0
  CheckBeforeAddOrUpdate(saleType, model, items)          // 数量/单价/税率校验，见2.6
  AddNewProdCust(model, items)                             // 客户料号自动沉淀，见2.7
```

### 2.4 取价链路 SetPriceByPriceLibrary（L2450-2524）——与采购侧不对称的关键代码

```csharp
private async Task<ApiResult> SetPriceByPriceLibrary(SalesOrderType saleType, SDM004_SalesOrder model, List<SDM004_SalesOrder_Item> listItem)
{
    if (!saleType.fIsPricing) return apiResult;   // L2456：类型未开启自动取价，直接放行不取价

    var shouldCalculateProfit = false;
    var profitRate = 0M;
    // L2463：公司间销售单独加价
    if (model.fIsTransfer == true && model.fToAccountID.HasValue && model.fSaTypCode == "30")
    {
        shouldCalculateProfit = true;
        var transferAccount = await _dal.Db.Queryable<T_Sys_Transfer_Account>()
            .Where(x => x.fCustID == model.fCustID && x.fAccountID == App.User.fAccountID).FirstAsync();
        profitRate = transferAccount?.fProfitRate ?? 0;
    }

    foreach (var item in listItem)
    {
        var result = await salesCommon.GetSalesPrice(new GetSalesPriceDTO {
            fBukrs, fCustID, fCurrCode, fRefUID, fProdID, fQty, fDate = 当前时间, fEndCust
        });                                        // 八要素匹配，见《销售报价与核价》册
        if (!result.success) { 失败"第{行号}行取价失败,原因是{msg},请设置该物料的价格库信息!"; break; }

        item.fPrice = 取价结果.fPrice; item.fTaxRate = ...; item.fNetPrice = ...
        if (shouldCalculateProfit)
        {
            item.fNetPrice = 取价结果.fNetPrice × (1 + profitRate/100);   // L2503：内部结算加价
            item.fPrice    = 取价结果.fPrice    × (1 + profitRate/100);
        }
        // L2507-2520：按价格库币种与订单币种的汇率关系换算，无汇率关系直接拦截
    }
}
```

**跨模块影响点**：公司间销售取价这一段直接查询`T_Sys_Transfer_Account`（账套间利润率关系表），这是系统管理模块维护的基础数据，销售订单只读不写。任何调整"公司间内部结算加价规则"的需求，改动点应该在这张基础表的维护界面，不是在订单业务代码里加特殊分支。

### 2.5 fPlanMode定型时点（L599-618，落在HandleCore内）

```csharp
var plan = ProdPlans?.FirstOrDefault(r => r.fProdID == item.fProdID && r.fBukrs == model.fBukrs);
if (plan != null)
{
    item.fPlanMode = plan.fPlanMode ?? "MTS";
    if (saleType?.fIsProject ?? false) item.fPlanMode = "MTP";
    else if (item.fPlanMode == "ITH") item.fPlanMode = "MTS";
}
else { item.fPlanMode = "MTS"; }
```

**跨模块影响点**：`fPlanMode`（MTO/MTS/MTR/MTP）在订单保存这一步就写死，直接决定后续SDM005出库单的库存主键路由与库存池隔离（见《发货出库》册）。这意味着"这批货走哪个库存池"的决策点在订单，不在出库——排查出库单库存归集异常时，第一步应该回查订单保存时`BDM017_ProdBase.ProdPlan`表里这个物料的计划属性配置，而不是只看出库单本身的代码。

### 2.6 CheckBeforeAddOrUpdate → CheckPriceAndRate（L2382-2441）

```csharp
CheckPriceAndRate(saleType, model, listItem)
  数量≤0（非删除行） → 失败"订单数量不能小于等于0!"
  单价或未税单价=0：
    saleType.fIsZeroPrice为假 且 非(服务类型且fIsSample) → 失败"含税单价或不含税单价不允许同时为0!"
  税率=0：
    saleType.fIsZeroTax为假 → 失败"税率不允许为0!"
```

源码里`fIsSample`（是否样品）、`fIsZeroPrice`（允许0单价）、`fIsZeroTax`（允许0税率）三个订单类型开关的语义直接写在内联注释里——样品订单允许单价为0走特殊账务流程，但服务类销售订单（`fShipType==2`）不适用样品豁免。

### 2.7 客户料号自动沉淀 AddNewProdCust（L173-218）

【伪代码提炼，逐字源码见L173-218】
```
AddNewProdCust(model, listItem)
  for each item in listItem:
    hasProdCust = ProdCustMst表中是否已存在(关联UID, 物料ID, 客户ID, 客户物料编号)组合
    if !hasProdCust && 客户物料编号非空 && 客户ID有值 && 物料ID有值:
      插入一条ProdCustMst记录（携带客户物料编码/名称/描述及中英文）
```

对照表随业务使用自然生长，不需要专职维护；代价是录错的客户料号也会被沉淀，需要靠数据治理定期清洗。

### 2.8 Audit 审核四联动（L1304-1464）

```csharp
public async Task<ApiResult> Audit(entity)
{
    // 闸门：dbModel.fStatusCode==20 → "单据已审核，则不允许重复审核" L1314-1319
    var saleType = GetSalesOrderType(dbModel.fSaTypCode);

    // 联动①冲销预测（L1324）：saleType.fIsWriteOff
    if (saleType.fIsWriteOff) result = await CreateForecast(entity);   // 见2.9

    // 联动②服务性订单直生应收（L1334）：fShipType==2 && fIsChkToARBill
    if (saleType.fShipType == 2 && saleType.fIsChkToARBill)
    {
        var arbillModel = dbModel.Adapt<ARBill>();
        arbillModel.fARBillType = "AR"; arbillModel.fARSrcType = "50";
        arbillModel.fAROrderNo = "SO" + Unix时间戳;                     // L1343：编号规则用时间戳，非"模块+三位数字"惯例
        var re = await new CalcDueDate().CalcDueDateResult(new CalcDueDateRequest{ fDate, fTermsCode, fTermsKind=1 });
        arbillModel.fDueDate = re.response;
        arbillModel.fRevStatus = 1;                                     // 核销状态：未结算
        arbillModel.fStatusCode = 20; arbillModel.fStatus = "已审核";   // 直接写死已审核，不经Audit()
        // 明细：fSourceSeq=行ID、fDocMstID/fDocItemNo 双向锚定
        await salesCommon.SaveARBill(dto, true);                        // 保存并（内部）审核
    }

    // 联动③抛转采购订单（L1398-1456，源码注释"16269 需求 20250225 add by wf"）
    if (dbModel.fTranStatus != 20 && dbModel.fTargetNo为空
        && dbModel.fIsTransfer == true && dbModel.fToAccountID.HasValue
        && dbModel.fSaTypCode == "30")
    {
        var apiResult = await CreatePuOrderAsync(entity);
        失败 → "抛转采购订单失败! {msg}"
        成功 → dbModel.fTranStatus=20; fTargetNo=生成的采购订单号; fPoOrderNo=同值   // 源码注释原文："fPoOrderNo与fTargetNo重复"
    }

    _businessBase.Audit(entity);
}
```

**采购订单侧的反向抛转是独立机制**：采购订单PUM004审核时若`fPuTypCode=="GS"`会反向抛转生成销售订单，与本处的销售抛采购是两段完全独立的代码、各自的触发条件也不同（`fSaTypCode=="30"`销售类型 vs `fPuTypCode=="GS"`采购业务类型），不是同一段代码根据方向切换分支——这一点在跨模块讲解时容易被简化成"一个开关两个方向"，源码里其实是两套独立实现。

### 2.9 CreateForecast 预测冲销与均化（L1864-2000）

【伪代码提炼，逐字源码见L1864-2000】
```
CreateForecast(entity)
  查T_SDD_Fcst_Clash_Master是否已按本订单号生成过 → 已存在直接返回成功（防重）
  取本订单全部明细的物料ID列表
  取"参加预测冲销"的预测类型ID列表（SalesFcstType.fIsWriteOff==true）
  查候选预测明细：
    WHERE (!fIsSplit || (fIsSplit && fOrgSeqNo.HasValue))    // 均化锚定条件，L1891
      && 预测单已审核 && 未结案 && 同公司 && 物料在本订单物料列表内 && 类型在参加冲销列表内
  按冲销日期排序、按物料分组（ReSortFcstList）
  逐物料生成冲销明细（CreateClashBySalesItem）
  若冲销明细为空 → 直接返回成功
  生成冲销单表头：fFTSrcType="20"、fStatusCode=20、fStatus="已审核"、_ExtFlags=8   // 直接写死已审核，不走Audit()流程——与核价单AddPrice"写死fStatusCode=20"是同一套手法在销售链的第三次出现
  saleFcstClashBiz.Add(冲销单)
  若生成成功且冲销单ID有效 → 释放该冲销单对应的锁库占用（LockInvAsync）
  更新被冲销的预测明细的"已冲销数量"（ReduceKillQty）
  真正落库更新预测明细的核销记录（CreateFcstClashRecords）
```

**均化条件`(!fIsSplit || (fIsSplit && fOrgSeqNo.HasValue))`的业务含义**：预测按周期拆分后，只有"没拆分的预测行"或"拆分且能锚定到原始行"的预测行才参与冲销，防止一笔预测被拆分成多行后被重复冲销多次。

### 2.10 UnAudit：八重闸（L2091-2165，不是"七重"）

```csharp
public async Task<ApiResult> UnAudit(entity)
{
    // L2102 冲销预测单已生成 → "有冲销预测单不允许反审核"
    // L2111 IsTransToARBill：应收单已生成 → "已生成应收发票,不能反审核!"；销售发票已生成 → "已生成销售发票,不能反审核!"
    // L2117 已抛转 → "已抛转不允许反审核!"
    // L2124 销售出库单存在（查T_InvD_DocItem_SD） → "已有销售出库单不允许反审核"
    // L2131 销售发货单存在 → "已有销售发货单不允许反审核"
    // L2138 生产/委外工单存在（查T_PPD_Work_Order_Item，fWoSrcType in (10,20)） → "已有生产工单不允许反审核"
    // L2145 外部单据号fSourceNo非空 → "已有外部单据号：{fSourceNo}不允许反审核"
    // L2150 收款单存在（fARBillType in RECV-Bill/RECV-Inter，fDealingsSrcType="11"） → "已有收款单据不允许反审核"
    _businessBase.UnAudit(entity);
}
```

**代码质量小发现**：`isTransf`（已抛转判断）在本方法（L2117）和公共前置校验`CheckBeforeOperate`（L2288，Update/UnAudit/Delete都会先过一遍这个前置校验）里各查了一次，同一次UnAudit调用会执行两次完全相同的"是否已抛转"数据库查询——不影响结果正确性，但是一处可以合并的重复查询，见第7章技术风险。

### 2.11 TurnSoOut：转出库五重校验并直接编排出库模块（L928-1257）

```csharp
public async Task<ApiResult> TurnSoOut(entity)
{
    // L931 recordIdList为空 → "没有选中任意行!"
    // L935 fPlantID==0 → "请选择工厂!"
    CheckTurnSoOutParam(dbEntity)          // 见下方，五重校验
    var saleOutBiz = App.GetService<IBusinessProvider>().GetBusiness<SDM005_SalesOutDTO>();
    saleOutBiz.DoAction("Picking", pickingRequest)   // fPickingRules="FIFO"，直接调用出库单模块的拣货动作
    pickingList中存在仓位为0的记录 → "存在仓库或者仓位为0的错误库存数据,无法转出库,请检查库存数据!"
    CopySalesOut(...) 组装出库单草稿
    saleOutBiz.Add(paramSalesOutDTO)       // 直接新增出库单，失败时把"手动创建"作为兜底提示，不是强制手动
}

CheckTurnSoOutParam(entity)   // L1215-1257
    fStatusCode==0（未审核） → "销售订单未审核不能转出库!"
    明细为空 → "至少选择一行销售订单!"
    主表或明细fCloseCode!=0（已过账/已结案） → "销售订单(明细)已过账不能转出库!"
    存在"可出库数量≤0或本次出货数量≤0"的行 → "存在可出库数量小于等于0或出货数量小于等于0的数据!"
    fCurrentSaleOutQty > fCurrInvNum（可出库数量大于当前库存数） → "可出库数量大于当前库存数!"
```

**代码质量发现（真实存在的重复bug）**：`CheckTurnSoOutParam`方法里L1239-1242和L1244-1248**两段代码完全相同**——都是判断`fCurrentSaleOutQty > fCurrInvNum`并返回同样的错误消息"可出库数量大于当前库存数!"，是一处逐字复制的冗余判断，不影响业务结果（判断逻辑本身没错，只是多算了一次），但属于可以合并的重复代码，见第7章。

**跨模块编排细节**：`TurnSoOut`不是"校验完了提示用户去出库模块手动建单"，是**直接调用出库单业务对象的`DoAction("Picking", ...)`拿到FIFO拣货结果，再直接`Add`生成出库单**——销售订单模块在代码层面直接编排了出库模块的动作，两个模块的业务边界在这里是模糊的（订单模块持有出库模块的`IBusinessProvider`引用并直接调用）。

## 3 转单机制

### 3.1 转销售发票过滤器

```sql
sm.fStatusCode = 20
AND EXISTS (SELECT 1 FROM T_SDD_Sales_Item smi WITH(NOLOCK)
            WHERE sm.fSalesOrderID = smi.fSalesOrderID
              AND ABS(smi.fQty) - ABS(ISNULL(smi.fAccumInvoiceNum,0)) > 0)
```

`ABS()`绝对值包裹是为适配红字订单：负数订单的数量与开票量均为负，绝对值比较才能保证红字订单可以转红字发票——这是负数业务在过滤器层的通用处理范式，采购侧发票匹配同样有类似的红蓝混选拦截逻辑（见《对账开票与结算》册）。

### 3.2 转收款单过滤器

```sql
ISNULL(sm.fOrderAffirm,-1) NOT IN (30,0,2)
AND EXISTS (SELECT 1 FROM ... si.fCloseCode=0 AND ISNULL(si.fIsGifts,0)=0
    AND si.fTrAmt - ISNULL(si.fPrepaymentsTrAmt,0) - ISNULL(si.fAccumInvoiceAmt,0) > 0)
```

可收金额=含税金额-预付金额-已开票金额。赠品行（`fIsGifts=1`）不参与收款过滤——赠品本身不收钱，这条判断是防止赠品行的金额字段异常被误算进可收范围。

## 4 审核联动全景

| 联动 | 触发条件 | 启停状态 | 生成/影响对象 |
|------|----------|----------|----------------|
| 冲销销售预测 | `saleType.fIsWriteOff` | 活跃 | T_SDD_Fcst_Clash_Master（直接写fStatusCode=20，不经Audit） |
| 服务性订单直生应收 | `fShipType==2 && fIsChkToARBill` | 活跃 | ARM008_ARBill（Add即Audit，编号规则例外用时间戳） |
| 抛转采购订单 | `fSaTypCode=="30"` 公司间 | **活跃**（对称的采购抛销售是`fPuTypCode=="GS"`，两者是独立实现，不是同一开关的两个方向） | PUM004_PurchaseOrder（自动生成并自动审核） |
| 行级变更控制 | `fCloseCode` | 活跃 | 已结案行不可变更 |

## 5 Controller与DoAction端点表

| 端点 | DoAction | 功能 |
|------|----------|------|
| TurnSoOut | TurnSoOut | 转销售出库（五重校验+直接编排出库模块拣货） |
| TransRecvBill | TransRecvBill | 转收款单（可收金额过滤） |
| SelectSOItems | SelectSOItems | 选单查询 |
| ChangeSaveCheck | ChangeSaveCheck | 变更保存校验 |
| GetTransInfo / GetDataSource / TransOrderQuery | 同名 | 转单信息、数据源、通用查询 |

其余标准动作（Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Close/UnClose/Change/Import/Export）均通过`business.DoAction(actionName, entity)`按名称字符串路由到本文件内对应的public方法，不在Controller里单独声明路由。

## 6 二开指南

| 需求 | 落点 | 说明 |
|------|------|------|
| 发货前信用复查 | `TurnSoOut`前加一次`UseCredit`复查 | 当前只在保存时校验一次，长交期订单发货时客户可能已经超额 |
| 负毛利订单审批流 | `fIsNegProfit`路由管理层审批 | 当前只标记不阻断，可在此基础上加审批网关 |
| 信用占用口径调整 | `CustCreditCalculator`组件内部 | 只能改组件，禁止绕过组件直接改额度表 |
| 预测冲销策略调整 | `CreateForecast`匹配条件（L1886-1897） | 谨慎，均化锚定逻辑`fOrgSeqNo`一旦改错会导致预测重复冲销或漏冲 |
| 公司间加价规则调整 | `T_Sys_Transfer_Account`基础数据维护界面 | 不要在`SetPriceByPriceLibrary`里加特殊分支，改配置表 |

**开发约束（铁律）**：①信用计算必须走`CustCreditCalculator`组件；②红字单据相关的转单过滤器必须用`ABS()`包裹数量/金额比较；③预测冲销/均化相关改动必须先理解`fOrgSeqNo`锚定机制，不能凭直觉改WHERE条件；④公司间抛转的两个方向（销售抛采购/采购抛销售）是两套独立实现，改一处不会影响另一处，也不能假设改了一处另一处会同步生效。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 重复的"已抛转"校验 | L2117 UnAudit内 + L2288 CheckBeforeOperate内 | 同一次UnAudit调用执行两次相同的数据库查询，不影响正确性，属可优化项 |
| 逐字重复的库存校验块 | `CheckTurnSoOutParam`L1239-1242与L1244-1248 | 两段完全相同的判断逻辑连续出现，是复制粘贴遗留，建议清理但不紧急（不影响正确性） |
| ARBill编号规则例外 | L1343 `fAROrderNo = "SO" + Unix时间戳` | 打破系统"模块代号+三位数字"编号惯例，报表/对账脚本如果按固定格式解析单号会在这类单据上出错 |
| 双份实体类的同步风险 | `Sales/SalesOrder`与`PPM/WorkOrder`两份`SDM004_SalesOrder`实体 | 新增字段时若只改一份，PPM侧读取会拿不到新字段，属于隐性技术债 |
| NOLOCK脏读 | 全文件大量`With(SqlWith.NoLock)`查询 | 高并发下存在读到未提交数据的可能性，属系统一贯风格，不是本单据特例 |
| 三币精度舍入 | 全部金额字段按各自精度字段计算 | 与事实库"精度与期间控制"范式一致，改动金额计算逻辑必须同步处理三套币种 |

## 8 跨模块影响点

| 本单据的变更/状态 | 波及模块 | 具体机制 |
|--------------------|----------|----------|
| `fPlanMode`定型（保存时） | 库存/成本 | 决定SDM005出库单的库存主键路由与库存池隔离（见《发货出库》册） |
| 审核触发冲销预测 | 计划/MRP | 扣减`T_SDD_Fcst_Item`，防止MRP需求重复计算 |
| 审核触发抛转采购订单 | 采购 | 自动生成并自动审核对方公司的PUM004采购订单 |
| 信用额度占用/释放 | 应收/收款 | 与ARM004收款核销共用同一套`CustCreditCalculator`账本 |
| 客户料号自动沉淀 | 基础数据 | 写入`ProdCustMst`，影响后续订单的客户料号自动匹配 |
| 公司间加价 | 系统管理 | 读取`T_Sys_Transfer_Account`基础数据，改价规则应在该表维护而非本单据代码 |

对应《全局精髓与模块关联册》条目：Actions生命周期与前端权限位/后端硬拦截、"直接写死状态跳过Audit()"范式（本单据的冲销单/应收单生成均属此范式，第三次在销售链出现）（销售链收尾后填入具体编号）。

## 9 实体速查表

### 9.1 主表 T_SDD_Sales_Master（111个字段，从实体类注释直接提取）

| 字段 | 中文注释 | 落库/IsIgnore |
|------|----------|----------------|
| fBukrs | 集团/公司 | 落库 |
| fBukrsName | 公司名称 | 落库 |
| fSalesOrderID | 销售订单ID | 落库 |
| fSalesOrderNo | 销售单号 | 落库 |
| fSaTypCode | 销售类型编号 | 落库 |
| fSaTypName | 销售类型描述 | IsIgnore不落库 |
| fSaTypName_En | 销售类型英文描述 | IsIgnore不落库 |
| fDate | 日期 | 落库 |
| fDepartID | 部门ID | 落库 |
| fDepartCode | 部门编号 | IsIgnore不落库 |
| fDepartName | 部门名称 | IsIgnore不落库 |
| fCustCode | 客户编号 | IsIgnore不落库 |
| fCustName | 客户名称 | 落库 |
| fARCode | 应收客户编号 | 落库 |
| fSalerID | 业务员ID | 落库 |
| fSalerCode | 业务员编码 | IsIgnore不落库 |
| fSalerName | 业务员 | 落库 |
| fCurrCode | 币别编号 | 落库 |
| fCurrName | 币别名称 | IsIgnore不落库 |
| fCurrRate | 汇率 | 落库 |
| fSndCurrRate | 汇率(第二本币) | 落库 |
| fTermsCode | 收款方式编号 | 落库 |
| fTermsName | 收款方式 | IsIgnore不落库 |
| fExplanation | 摘要 | 落库 |
| fSaleStyle | 销售方式 | 落库 |
| fSaleStyleName | 销售方式 | IsIgnore不落库 |
| fRecCust | 收货方 | 落库 |
| fCustAddr | 交货地址 | 落库 |
| fDeliveryDate | 交货日期 | 落库 |
| fDeliveryStyle | 交货方式 | 落库 |
| fDeliveryStyleName | 交货方式 | IsIgnore不落库 |
| fContact | 联系人 | 落库 |
| fFromPort | 启运港 | 落库 |
| fToPort | 目的港 | 落库 |
| fIsTransfer | 是否抛转 | 落库 |
| fTranStatus | 抛转状态 | 落库 |
| fTran | 抛转状态 | IsIgnore不落库 |
| fToAccountID | 抛转账套ID | 落库 |
| fAccountName | 抛转账套 | IsIgnore不落库 |
| fTargetNo | 抛转单号 | 落库 |
| fSourceNo | 来源单号 | 落库 |
| fSoSrcType | 来源类型 | 落库 |
| fSoSrcTypeName | 来源类型 | IsIgnore不落库 |
| fIsAutoPricing | 是否自动取价 | 落库 |
| fTotalProfitAmt | 毛利润(本币) | 落库 |
| fProfitRate | 毛利率% | 落库 |
| fIsNegProfit | 是否负利润 | 落库 |
| fPoOrderNo | 采购订单号 | 落库 |
| fHeadDisRate | 折扣率% | 落库 |
| fTotalTrAmt | 含税总额(原币) | 落库 |
| fTotalNetTrAmt | 未税总额(原币) | 落库 |
| fTotalTaxTrAmt | 税额(原币) | 落库 |
| fTotalDisTrAmt | 折扣额(原币) | 落库 |
| fTotalFinalTrAmt | 折后总额(原币) | 落库 |
| fTotalAmt | 含税总额(本币) | 落库 |
| fTotalNetAmt | 未税总额(本币) | 落库 |
| fTotalTaxAmt | 税额(本币) | 落库 |
| fTotalDisAmt | 折扣额(本币) | 落库 |
| fTotalFinalAmt | 折后总额(本币) | 落库 |
| fTotalSndAmt | 含税总额(第二本币) | 落库 |
| fTotalNetSndAmt | 未税总额(第二本币) | 落库 |
| fTotalTaxSndAmt | 税额(第二本币) | 落库 |
| fTotalDisSndAmt | 折扣额(第二本币) | 落库 |
| fTotalFinalSndAmt | 折后总额(第二本币) | 落库 |
| fPrePayAmt | 预收金额(本币) | 落库 |
| fRemainCredit | 剩余信用额度(本币) | 落库 |
| fARAmount | 实际应收(本币) | 落库 |
| fUnPost | 未过账发货(本币) | 落库 |
| fSaleCredit | 在途订单金额(本币) | 落库 |
| fOverdueAmt | 逾期金额(本币) | 落库 |
| fDepositTrAmt | 订金(原币) | 落库 |
| fDepositRate | 订金率% | 落库 |
| fIsImport | 导入标志 | 落库 |
| fRefCode | 项目编号 | 落库 |
| fIsCancel | 作废 | 落库 |
| fOrderAffirm | 确认标志 | 落库 |
| fPayDate | 付款日期 | 落库 |
| fAffirmManID | 确认人ID | 落库 |
| fVersionNo | 版本号 | 落库 |
| fBoxMark | 箱唛 | 落库 |
| fPackNote | 箱唛 | 落库 |
| fRemark | 备注 | 落库 |
| fAttach | 附件 | 落库 |
| fAttachNumber | 附件数 | 落库 |
| fPrintCount | 打印次数 | 落库 |
| fIsArchived | 是否归档 | 落库 |
| fIsStamped | 是否盖章 | 落库 |
| fArchivedNote | 归档备注 | 落库 |
| fStatusCode | 状态代码 | 落库 |
| fStatus | 状态 | 落库 |
| fCreatorID | 录入人编号 | 落库 |
| fCreator | 录入人 | 落库 |
| fCDate | 录入时间 | 落库 |
| fModifierID | 修改人编号 | 落库 |
| fModifier | 修改人 | 落库 |
| fModiDate | 修改时间 | 落库 |
| fApproverID | 审核人编号 | 落库 |
| fApprover | 审核人 | 落库 |
| fAppDate | 审核时间 | 落库 |
| fCommitCode | 提交状态代码 | 落库 |
| fCommit | 提交状态 | 落库 |
| fCommitID | 提交人编号 | 落库 |
| fCommitNa | 提交人 | 落库 |
| fCommitDate | 提交时间 | 落库 |
| fCloseCode | 结案状态代码 | 落库 |
| fClose | 结案状态 | 落库 |
| fCloseID | 结案人编号 | 落库 |
| fCloseNa | 结案人 | 落库 |
| fCloseDate | 结案时间 | 落库 |
| fPlantID | 工厂ID | IsIgnore不落库 |
| fShipType | 出货类型（0:转出库单、1:转销售发货单、2:无） | IsIgnore不落库 |

### 9.2 明细 T_SDD_Sales_Item（133个字段，从实体类注释直接提取，重点字段附业务说明）

| 字段 | 中文注释/业务说明 | 落库/IsIgnore |
|------|----------|----------------|
| fBukrs | 集团/公司 | 落库 |
| fBukName | 公司全称 | IsIgnore不落库 |
| fRecordID | 行ID | 落库 |
| fSalesOrderID | 销售订单ID | 落库 |
| fSeqNo | 序号 | 落库 |
| fProdID | 产品ID | 落库 |
| fProdCode | 物料编号 | 落库 |
| fRefUID | 关联UID | 落库 |
| fProdName | 物料名称 | 落库 |
| fProdName_En | 物料英文名称 | 落库 |
| fUnitCode | 单位 | 落库 |
| fQty | 数量 | 落库 |
| fPmcDate | 建议交货日期 | 落库 |
| fDeliveryDate | 交货日期 | 落库 |
| fNetPrice | 不含税单价 | 落库 |
| fPrice | 含税单价 | 落库 |
| fPricePer | 价格单位 | 落库 |
| fIsGifts | 是否赠品 | 落库 |
| fTaxRate | 税率% | 落库 |
| fTaxCode | 税率编号 | 落库 |
| fTaxDesc | 税率 | IsIgnore不落库 |
| fInvoiceType | （无注释） | IsIgnore不落库 |
| fNetTrAmt | 未税金额(原币) | 落库 |
| fTrAmt | 含税金额(原币) | 落库 |
| fTaxTrAmt | 税额(原币) | 落库 |
| fDisRate | 折扣率% | 落库 |
| fDisTrAmt | 折扣额(原币) | 落库 |
| fFinalTrAmt | 折后金额(原币) | 落库 |
| fRefProdCode | 客户物料编号 | 落库 |
| fRefProdName | 客户物料名称 | 落库 |
| fRefProdName_En | 客户物料英文名称 | 落库 |
| fCostPrice | 参考成本价(本币) | 落库 |
| fProfitAmt | 毛利润(本币) | 落库 |
| fProfitRate | 毛利率% | 落库 |
| fIsNegProfit | 是否负利润 | 落库 |
| fSendQty | 发货数量：已做销售出库单数量-已做销售退货单数量，由销售出库单和销售退货单保存时更新 | 落库 |
| fOutQty | 出库数量：已过账销售出库单数量，由销售出库单过账后更新 | 落库 |
| fRetQty | 退货数量：已过账退货数量，由销售退货单过账后更新 | 落库 |
| fUnSendQty | 未发货数量：fQty-fSendQty，实时计算不做保存 | 落库 |
| fUnOutQty | 未出库数量：fQty+fRetQty-fOutQty，实时计算不做保存 | 落库 |
| fInvoiceQty | 发票数量：已开发票数量 | 落库 |
| fCBomID | 客户BOM | 落库 |
| fCBomCode | 客户Bom编号 | IsIgnore不落库 |
| fEndCust | 终端客户 | 落库 |
| fRemark | 备注 | 落库 |
| fProdDesc | 物料描述 | 落库 |
| fProdDesc_En | 物料英文描述 | 落库 |
| fRefProdDesc | 客户物料描述 | 落库 |
| fRefProdDesc_En | 客户物料英文描述 | 落库 |
| fLTInStock | 运输提前期 | 落库 |
| fInnerPerQty | 内箱容量 | 落库 |
| fInnerWidth | 内箱宽 | 落库 |
| fInnerHeight | 内箱高 | 落库 |
| fInnerLength | 内箱长（无注释，推断） | 落库 |
| fInnerLUnitCode | 内箱长度单位 | IsIgnore不落库 |
| fOuterLUnitCode | 外箱长度单位 | IsIgnore不落库 |
| fOuterPerQty | 外箱容量 | 落库 |
| fOuterLength | 外箱长 | 落库 |
| fOuterWidth | 外箱宽 | 落库 |
| fOuterHeight | 外箱高 | 落库 |
| fVolume | 体积 | 落库 |
| fSourceNo | 来源单号 | 落库 |
| fSourceSeq | 来源序号 | 落库 |
| fPoOrderNo | 采购订单号 | 落库 |
| fPoOrderSeq | 采购订单序号 | 落库 |
| fCloseCode | 结案状态代码 | 落库 |
| fClose | 结案状态 | 落库 |
| fCloseID | 结案人编号 | 落库 |
| fCloseNa | 结案人 | 落库 |
| fCloseDate | 结案时间 | 落库 |
| fBasePrice | 含税单价(基本单位) | 落库 |
| fBaseNetPrice | 不含税单价(基本单位) | 落库 |
| fBaseQty | 数量(基本单位) | 落库 |
| fBaseSendQty | 发货数量(基本单位) | 落库 |
| fBaserOutQty | 出库数量(基本单位) | 落库 |
| fBaseRetQty | 退货数量(基本单位) | 落库 |
| fBaseUnSendQty | 未发货数量(基本单位) | 落库 |
| fBaseUnOutQty | 未出库数量(基本单位) | 落库 |
| fBaseInvoiceQty | 开票数量(基本单位) | 落库 |
| fBoxQty | 箱数 | 落库 |
| fBaseUnitQty | 单位数量分子 | 落库 |
| fUnitQty | 单位数量分母 | 落库 |
| fBatchNo | 批号 | 落库 |
| fCostObjID | 成本对象代码 | 落库 |
| fIsHaveMrp | 是否参加过MRP计算 | 落库 |
| fIsInForecast | 是否预测内 | 落库 |
| fCustPoNo | 客户订单号 | 落库 |
| fCustPoSeq | 客户订单行号 | 落库 |
| fMtoNo | 计划跟踪号 | 落库 |
| fPlanMode | 计划模式（MTO/MTS/MTR/MTP，见2.5） | 落库 |
| fAmt | 含税金额(本币) | 落库 |
| fNetAmt | 未税金额(本币) | 落库 |
| fTaxAmt | 税额(本币) | 落库 |
| fDisAmt | 折扣额(本币) | 落库 |
| fFinalAmt | 折后金额(本币) | 落库 |
| fSndAmt | 含税金额(第二本币) | 落库 |
| fNetSndAmt | 未税金额(第二本币) | 落库 |
| fTaxSndAmt | 税额(第二本币) | 落库 |
| fDisSndAmt | 折扣额(第二本币) | 落库 |
| fFinalSndAmt | 折后金额(第二本币) | 落库 |
| fLockFlag | 锁库标志 | 落库 |
| fATPDeduct | 冲减标志 | 落库 |
| fShipType | 付运方法 | 落库 |
| fBoxMark | 箱唛 | 落库 |
| fAttach | 附件 | 落库 |
| fAttachNumber | 附件数 | 落库 |
| fCreatorID | 录入人编号 | 落库 |
| fCreator | 录入人 | 落库 |
| fCDate | 录入时间 | 落库 |
| fModifierID | 修改人编号 | 落库 |
| fModifier | 修改人 | 落库 |
| fModiDate | 修改时间 | 落库 |
| fPriceFrmFlag | 价格计算标识：0/null不含税计算含税，1含税计算不含税 | 落库 |
| fSendRetQty | 退货数量(做单) | 落库 |
| fBaseSendRetQty | 退货数量(基本单位)(做单) | 落库 |
| fLineUnion | 合并方式 | 落库 |
| fCurrentSaleOutQty | 转出库数量（界面实时字段，TurnSoOut用） | IsIgnore不落库 |
| fCurrInvNum | 当前库存数（界面实时字段，TurnSoOut用） | IsIgnore不落库 |
| fSpecial | 特殊权限 | IsIgnore不落库 |
| fConfigurableFlag | 物料是否可配置 | IsIgnore不落库 |
| fIsCustBom | 是否使用客户BOM | IsIgnore不落库 |
| fIsNeedSN | 序列号管理 | IsIgnore不落库 |
| fQtyPrecision | 数量精度（无注释，推断） | IsIgnore不落库 |
| fReplenishmentQty | 补货数量 | 落库 |
| fBaseReplenishmentQty | 补货数量(基本单位) | 落库 |
| fPoItemID | 采购订单行ID | 落库 |
| fAccumInvoiceNum | 累计开票数量（无注释，推断） | 落库 |
| fAccumInvoiceAmt | 累计开票金额（无注释，推断） | 落库 |
| fPayBillNum | 关联付款单数量（无注释，推断） | 落库 |
| fPayBillAmt | 关联付款单金额（无注释，推断） | 落库 |
| fPrepaymentsNum | 预付数量（无注释，推断） | 落库 |
| fPrepaymentsAmt | 预付金额（无注释，推断） | 落库 |
| fPrepaymentsTrAmt | 预付金额(原币)（无注释，推断） | 落库 |

---

*OTC链：销售订单册已按v4.0标准重排，与《销售报价与核价》册互链。下一步：销售预测与冲销、发货出库、销售退货、发票收款核销。*
