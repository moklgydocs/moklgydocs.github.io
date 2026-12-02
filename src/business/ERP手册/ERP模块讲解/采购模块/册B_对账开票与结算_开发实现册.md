# 对账开票与结算 · 开发实现册

PUM019_VenderBillCheck ｜ PUM020_PurchaseInvoice ｜ PUM021_PurchaseSettled ｜ PUM025_PUSettledQuery

![采购模块功能菜单](../../ERP模块菜单图片/采购模块.png)

![采购模块业务流程图](../../流程图/采购模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《对账开票与结算 · 业务与设计册》与《全局精髓与模块关联册》（采购链收尾后产出）。

> 范围与目录对应关系：本册覆盖四个Business模块——`PUM019_VenderBillCheck`（对账查询工具）、`PUM020_PurchaseInvoice`（发票，含发票识别OCR）、`PUM021_PurchaseSettled`（结算单载体+人工操作外壳）、`PUM025_PUSettledQuery`（结算引擎本体，约3,800行，真正的匹配/生成逻辑都在这里）。讲PUM021时会不断跳到PUM025，这不是行文混乱，是源码本身的职责划分。

## 1 数据实体与表结构

### 1.1 PUM019——没有专属物理表

`PUM019_VenderBillCheck.Model.PUM019_VenderBalance`（`ZURU_ERP.Base.BusinessModel/../PUM019_VenderBillCheck/PUM019_VenderBillCheck.Model/PUM019_VenderBalance.cs` L11）标注`[SugarTable("", "ZURU_ERP")]`——**表名是空字符串**，且绝大多数字段标了`[SugarColumn(IsIgnore = true)]`。这不是遗漏，是明确设计成"运行时查询结果的容器类"，不对应任何持久化表。`PUM019_BillDetail`同理。它组合进`PUM019_VenderBillCheckDTO`（`Mst`=`PUM019_VenderBalance`汇总行，`lstItem1`=`List<PUM019_BillDetail>`明细行），本质是给前端网格展示用的强类型返回结构。

### 1.2 T_PUD_Purchase_Invoice（采购发票主表，PUM020_PurchaseInvoice.cs）

| 字段 | 中文 | 落库/IsIgnore |
|------|------|---------------|
| fPurInvoiceID | 采购发票ID（主键自增） | 落库 |
| fPurInvoiceCode | 采购发票号 | 落库 |
| fPISrcType | 来源类型（30/40） | 落库 |
| fIsRed | 是否红字 | 落库 |
| fIsTransfer/fTargetNo/fTranStatus | 抛转标记 | 落库 |
| fOrderAffirm | 确认标志（GenPayAble成功后写32） | 落库 |
| fIdentifyInvoice/fIdentifyInvoiceCode/fInvoiceTotalAmt | 发票识别（OCR）相关 | 落库 |
| fVdrBankAccNo | 供应商银行账号 | 落库 |
| fBukName/fPlantCode/fPlantName/fVdrCode/fPuTypCode/fPuTypName/fDepartCode/fDepartName/fBuyerCode/fBuyerName/fCurrName/fBankAccNo/fSettlement/fTermsCode/fTermsName/fCPrecision/fFCPrecision/fSCPrecision | 关联展示字段 | IsIgnore |

主表共约70个字段，上表列出核心业务字段；金额字段三币成组（原币fTotalTrAmt系/本币fTotalAmt系/第二本币fTotalSndAmt系），命名规律与已定稿的其他单据一致，不重复列全。

### 1.3 T_PUD_Purchase_Invoice_Item（采购发票明细，PUM020_PurchaseInvoice_Items.cs）

| 字段 | 中文 | 落库/IsIgnore |
|------|------|---------------|
| fPurInvoiceItemID/fPurInvoiceID | 明细主键/发票主表ID | 落库 |
| fPoItemID/fPoBillID | 来源订单行/订单ID | 落库 |
| fSeqItemID | 来源细表ID（暂估应付明细ID，40路径用） | 落库，`[Required]` |
| fQty/fBaseQty/fNetPrice/fPrice/fTaxRate | 数量/基本单位数量/单价/税率 | 落库 |
| fAccumSettNum/fAccumSettMny | 累计结算数量/金额 | 落库 |
| fPayBillNum/fPayBillAmt | 累计付款数量/金额 | 落库 |
| fIsAPBill | 是否已生成应付单 | 落库 |
| fIsUpdAmt/fIsUpdQty/fIsChkToARBill | 物料类型金额/数量更新开关、是否核算到应付 | **IsIgnore不落库**，审核时动态查询写入内存对象 |
| fMTypeCode/fBaseUnitCode/fBrandName/fPlantID/fQPrecision/fPPrecision/fCPrecision | 关联展示/精度字段 | IsIgnore |

### 1.4 T_PUD_Purchase_Settled / T_PUD_Purchase_Settled_Item（PurchaseSettled.cs / PurchaseSettledItem.cs）

主表关键字段：`fPurSettledID`（主键）、`fPurSettledCode`、`fPoDate`（结算日期）、`fVirtualSettle`（是否虚拟发票的结算）、三币汇率与精度字段（IsIgnore）。

明细关键字段：`fPurInvoiceID`/`fPurInvoiceItemID`（正向发票）、`fRushInvoiceID`/`fRushInvoiceItemID`（冲销发票）、`fAPOrderID`/`fAPOrderItemID`（正向暂估）、`fRushAPOrderID`/`fRushAPOrderItemID`（冲销暂估）、`fDocMstID`/`fDocItemID`（出入库单来源，IsIgnore的是`fPoItemID`而不是这两个）、`fSettledRowTypeID`、`fTrType`/`fSubTrType`。`fSettledType`是L417-439的计算属性（get-only，`[SugarColumn(IsIgnore=true)]`），按四个ID字段是否非零现算InvoiceStock/RBInvoice/RBStock三值，不落库。

### 1.5 T_PUD_Rule_InvoiceStock（结算匹配11开关，PurSettledRule/T_PUD_Rule_InvoiceStock.cs）

11个布尔开关：`fBuyerSame`采购员相同、`fSeqItemIDSame`来源同一订单、`fBatchcodeSame`批次相同、`fprojectSame`项目相同、`fQtySame`数量相同、`fNetPriceSame`不含税单价相同、`fDeptSame`采购部门相同、`fPriceSame`含税单价相同、`fBukrsSame`公司相同、`fProdCodeSame`物料相同、`fVendorSame`供应商相同。全部`[Required]`，无主键之外的业务字段，是一张纯配置行的表。

## 2 生命周期与源码深读

### 2.1 PUM020发票的Add/Update/Delete：按来源类型分叉的前置校验

`PUM020_PurchaseInvoiceBusiness.cs` L71-155，Add/Update/Delete三个方法开头都是同一个模式：

```
【伪代码提炼，逐字源码见L71-155】
Add/Update/Delete(entity)
  if entity.Mst.fPISrcType == "30" → CheckSourcePO校验(公司/供应商/币种一致)
  if entity.Mst.fPISrcType == "40" → CheckSourceAP校验(公司/供应商/币种一致 + 蓝红不可混选)
  调用 _businessBase 对应基类方法完成实际增删改
```

`CheckSourceAP`（L1471-1502）里蓝红混选拦截的判断原文：

```csharp
// L1494-1499
if (itemList?.Where(x => x.fAmt > 0).Count() > 0 && itemList?.Where(x => x.fAmt < 0).Count() > 0)
{
    result.msg = _locator.GetResByLangPara("蓝字和红字的应付暂估单不可同时选择，请重新选择需要开票的暂估应付单");
    return result;
}
```

`CheckSourcePO`（L1439-1464）只有公司/供应商/币种三条一致性校验，**没有**这条蓝红互斥判断——两条路径的严格程度不对等，30路径理论上可以把正负数量的订单行混在一张发票里。

### 2.2 Audit：唯一的联动入口TransferPayAble

`Audit`方法（L157-177）审核成功后调用`TransferPayAble(entity, true)`（L1777-1865）。核心分支逻辑：

```
【伪代码提炼，逐字源码见L1777-1865】
TransferPayAble(mst, fAudit=true)
  剔除 fIsAPBill=true 或 fPoItemID=0 的行
  查系统参数 IsAutoAPBill，若未启用 → 直接返回（不生成任何应付/结算）
  查每行物料的 fMTypeCode → StockCommon.GetQtyOrPriceUpdateData 取该工厂该物料类型的
    fIsUpdQty / fIsUpdAmt 开关，写回内存对象（不落库）
  feeInvDto = 明细中 fIsUpdQty=false 且 fIsChkToARBill=true 且未结算完的行
    若非空 → 按 fConfig.fContVal：
      "1" → GenPayAble(feeInvDto, audit=true)   生成应付单并自动审核
      "2" → GenPayAble(feeInvDto, audit=false)  只生成应付单，不自动审核
      （其他值，包括未配置）→ 不生成
  prodInvDto = 明细中 fIsUpdQty!=false 的行
    若非空 → SettledInvoice(prodInvDto)  进结算引擎
```

`fConfig.fContVal`的"1/2两档"是新发现的细节：事实库此前只记录"费用类直生应付、存货类走结算"，没有记录费用类分支下还能选择"生成但不自动审核"（fContVal="2"），这一档给了财务人工复核费用发票的余地。

### 2.3 SettledInvoice：两条来源路径分派给结算引擎

L2256-2294，按`fPISrcType`分派：

```csharp
// L2265-2289
switch (mst.fPISrcType)
{
    case "30": // 来源采购订单
        var est = await GetSettledEstDetailByOrder(entity);
        var inv = await GetSettledInvDetail(entity);
        if (est == null || est.Count == 0)
        {
            result.msg = "当前入库单还未入库，该发票不可审核";
            return result;
        }
        result = await recBiz.DoAction("SettledInvoiceFromSameOrder", dto);  // 转发给PUM025
        return result;
    case "40": // 来源暂估应付
        var est = await GetSettledEstDetailByAPBill(entity);
        var inv = await GetSettledInvDetail(entity);
        result = await recBiz.DoAction("SettledInvoiceFromSameReceive", dto);  // 转发给PUM025
        return result;
}
```

`recBiz`是通过`_provider.GetBusiness<PUM025_PUSettledQueryDTO>()`拿到的PUM025业务对象，`DoAction`是进程内直接调用，**不经过HTTP，PUM025自己的Controller上也找不到`SettledInvoiceFromSameOrder`这个端点**——这条转发路径只能在源码里追，接口文档或Swagger上看不到。

### 2.4 GetSettledEstDetailByOrder：FIFO匹配的具体实现

L2301-2329：

```csharp
// L2317-2325（核心循环）
foreach (var item in entity.lstItem1)
{
    var apBillItem = tmp_apBillItems.Where(p => p.fPoItemID == item.fPoItemID)
                                     .OrderBy(x => x.fCDate).ToList();  // 按录入时间升序=FIFO
    decimal? qty = item.fQty;
    foreach (var apItem in apBillItem)
    {
        if (qty <= 0) { break; }
        var est = tmp_estDetail.Where(p => p.fRecordID == apItem.fRecordID).FirstOrDefault();
        qty -= est.fUnRevQty;   // 用发票数量逐笔扣减暂估未核销数量
        estDetail.Add(est);
    }
}
```

`GetSettledEstDetailByAPBill`（L2336-2364，40路径用）是几乎相同的一份实现，唯一区别是匹配键从`fPoItemID`换成`fSeqItemID`（发票明细上记录的来源暂估明细ID），且**没有`if(qty<=0) break`这行短路判断**（L2356注释掉了）——意味着40路径即便发票数量已经耗尽，循环仍会把后续所有候选暂估行都加进结果集，属于同一逻辑两处实现但细节不同步的典型例子。

### 2.5 PUM025结算引擎：SettledInvoiceFromSameOrder的完整链路

`PUM025_PUSettledQueryBusiness.cs` L546-614：

```
【伪代码提炼，逐字源码见L546-614】
SettledInvoiceFromSameOrder(entity)
  拆分 feeInvDetail（费用行，本方法内不处理）/ invDetail（未结清金额>0的存货行）
       / estDetail（未核销金额>0的暂估行）
  invDetail 按 fPurInvoiceID 分组
  for 每组发票明细:
    esitems = estDetail 中 fPoItemID 相同的行
    if esitems非空:
      settledItem = SettledINVwithAPBill(invitems, esitems, SamePurOrder, 结算日期)
      加入 settledList
  if settledList非空:
    GenPurSettledBill(settledList)          → 写入 T_PUD_Purchase_Settled(_Item)
    ApportionFee(settledList, feeInvDetail, SamePurReceive, 按ProvisionalProcurementEstimates配置选分摊口径)
    GenPayAbleBill(settledList)             → 生成 APM001_PayAble 正式应付单
    GenRedBlueAPBillReturnBill(settledList) → 生成 fAPBillType="AP-REVERSAL" 红字回冲单
```

`SettledInvoiceFromSameReceive`（L474-540）结构几乎一样，分组键从`fPurInvoiceID`+按`fPoItemID`匹配换成按`fDocItemID`（出入库单明细）匹配，对应40路径"按同一张入库单"匹配暂估的语义。两个方法体量都在60-70行，重复度很高，是同一段逻辑对着两种匹配键各写了一份，没有抽公共方法。

### 2.6 11开关自动分组匹配：AutoSettledINVwithAPBill与"全局唯一规则行"

L896起：

```csharp
// L903（决定性的一行）
var invRule = await _dal.Db.Queryable<T_PUD_Rule_InvoiceStock>().With(SqlWith.NoLock).FirstAsync();
```

**没有任何`Where`条件**，永远取表里物理排序的第一行。后续`GroupByInvoiceByInvoiceStockRule`（L1645-1696）、`GroupByEstimateByInvoiceStockRule`（L1698-1730）都拿这同一条`invRule`去构造分组Key（`BuildKey`内部方法按11个开关里为`true`的维度拼接字段值），只有分组Key完全相同的发票行和暂估行才会被自动配对。这条路径（`AutoSettledINVwithAPBill`）由PUM025自己Controller暴露的`AutoSettled`端点触发，是一条独立于PUM020发票审核联动之外的**批量/手工触发的自动结算入口**。

### 2.7 GenRedBlueAPBillReturnBill：红字回冲单生成与"当期完全结算不生成回冲单"

L2388-2547起，关键跳过条件（L2398-2405）：

```csharp
// L2398-2405
string? fConVal = await sysConfig.GetSysConfigByConfCode("ProvisionalProcurementEstimates");
// 注释写的是"IsAutoGenPUInvDoc"（复制自其他模块的注释，与本处判断的配置项名字不一致，注释copy-paste未同步）
if (int.Parse(fConVal) > 2)
{
    result.success = true;
    return result;   // 直接跳过，不生成回冲单——对应【33879】需求
}
```

生成的回冲单核心字段赋值（L2469-2531，节选）：

```csharp
// L2475 单据类型标记
reAPBill.fAPBillType = "AP-REVERSAL";
// L2504-2531 数量/金额全部取反，fRevQty/fRevAmt等直接等于取反后的值（视为完全核销）
reAPItem.fQty = -1 * reAPItem.fQty;
...
reAPItem.fRevQty = reAPItem.fQty;
reAPItem.fRevAmt = reAPItem.fAmt;
```

**`fAPBillType`在系统里至少有三个取值**：`"AP"`（PUM005入库单正常暂估）、`"AP-RET"`（PUM006退货单红字暂估）、`"AP-REVERSAL"`（本组结算引擎生成的回冲）——事实库此前的记录只笼统写"红蓝回冲单"，没有点名这个具体枚举值，容易和PUM006的"AP-RET"混淆，实为两套不同场景的红字单据。

### 2.8 UpdateAPBill：核销回写公式的两处几乎重复实现

`PUM021_PurchaseSettledBusiness.cs` L371-493 与 `PUM025_PUSettledQueryBusiness.cs` L2815起，核心公式一致：

```csharp
// PUM021版 L415-428（正向暂估分支）
apItem.fRevQty += (oper) * item.fQty;
if (apItem.fRevQty == apItem.fQty)
{
    // 完全核销：直接取整原始金额，清掉之前累计计算可能产生的舍入误差
    apItem.fRevAmt = apItem.fAmt;
    apItem.fRevTrAmt = apItem.fTrAmt;
    apItem.fRevSndAmt = apItem.fSndAmt;
}
else
{
    // 部分核销：按各自币种精度分别四舍五入累加
    apItem.fRevAmt += (oper) * MathUtil.Round(item.fQty * apItem.fPrice * apItem.fPricePer, fPrec);
    ...
}
```

冲销分支（L442-485，`fRushAPOrderID`不为空时）多了一个`redOper`翻转：

```csharp
// L454-460
int redOper = 1;
if (apItem.fQty < 0) { redOper = -1; }   // 暂估本身是负数（红字）时翻转累加方向
apItem.fRevQty += oper * redOper * item.fQty;
```

## 3 转单机制

### 3.1 PUM019→PUM020：查询工具直转发票新增

`PoDetailToPoInVoiceAsync`（`PUM019_VenderBillCheckBusiness.cs` L788-807）不是标准TransOrder过滤器模式，是手写的DTO组装：按选中明细的`fPoItemID`查出对应订单/订单行的完整数据（`GetTransferDTO`，L814-837，走的是`T_DEVP_DataInterMst`里配置的动态SQL片段拼接，不是直接查实体），再调用`ModuleLoader.LoadModule`加载PUM020业务对象执行`TransferOrderFromPO`。

### 3.2 PUM004订单→PUM020发票（fPISrcType=30）

`TransferOrderFromPO`（L1093-1144起），字段映射核心：`bill.fPISrcType = "30"`（L1144），发票明细的`fPoItemID`/`fPoBillID`直接取自订单行主键，价格/税率沿用订单行数值。

### 3.3 APM008暂估应付→PUM020发票（fPISrcType=40）

`TransferOrderFromAP`（L1258-1311起），关键一行`bill.fIsRed = (firstOrder.fAPBillType == "AP-RET" ? true : false)`（L1310）——发票是否红字，直接由源头暂估单的类型决定，不是用户手动勾选，这也解释了为什么这条路径需要蓝红互斥校验（2.8/3.1已述）：源头暂估单本身就可能有正有负。

### 3.4 结算引擎→PUM021/APM001/APM008三张下游单据

见2.5伪代码，三次调用（`GenPurSettledBill`/`GenPayAbleBill`/`GenRedBlueAPBillReturnBill`）分别对应三张下游单据的字段映射，均在PUM025内部完成，不经过PUM020或PUM021各自的Controller层。

## 4 审核联动全景

| 触发单据 | 联动动作 | 启停状态 |
|---------|----------|----------|
| PUM020审核（fPISrcType=30，费用类） | GenPayAble生成应付单，按系统参数决定是否自动审核 | 启用（依赖`IsAutoAPBill`参数是否配置） |
| PUM020审核（fPISrcType=30，存货类） | SettledInvoiceFromSameOrder→结算引擎三件套 | 启用 |
| PUM020审核（fPISrcType=40） | SettledInvoiceFromSameReceive→结算引擎三件套 | 启用 |
| PUM025.AutoSettled端点 | AutoSettledINVwithAPBill按11开关全局规则批量匹配 | 启用，但只读配置表第一行 |
| PUM021.Delete | DeleteRedBlueAPBillReturnBill级联删除回冲单 + UpdateInvoice/UpdateAPBill负数回写 | 启用 |
| PUM021.Audit/Post | 直通基类，无额外联动代码 | 名义上存在，实际无自定义逻辑 |

## 5 Controller与DoAction端点表

| Controller | 端点 | 对应方法 |
|-----------|------|----------|
| PUM019_VenderBillCheckController | GetBillLinkInforUrl / GetBillDetailLinkInforUrl | 生成穿透查询链接 |
| | GetDataSourceInfoAsync | 动态字段多语言映射 |
| | PoDetailToPoInVoiceAsync | 转发到PUM020.TransferOrderFromPO |
| PUM020_PurchaseInvoiceController | TransferOrderFromPO / TransferOrderFromAP | 两条选单转单入口 |
| | IdentifyWriteback / IdentifyInvoice / GenerateByInvoice | 发票OCR识别三步（见二开指南6.4） |
| | CalcTotalAmount / GetProdDataSource / GetCurrencyDataSource / GetExchange / GetProdPricePer | 前端录入辅助计算/取数 |
| PUM021_PurchaseSettledController | （无自定义端点） | 仅继承`InitController`通用CRUD/生命周期 |
| PUM025_PUSettledQueryController | AutoSettled | 全局11开关规则批量自动匹配 |
| | SameProdSettled | 手工指定同物料匹配（`PUM025_ManualSettled`模型） |
| | NoInvoiceSettled | 无发票场景的暂估间互冲结算 |

`SettledInvoiceFromSameOrder`/`SettledInvoiceFromSameReceive`两个真正被PUM020审核流程调用最频繁的方法，**不在任何Controller里**，只能通过`business.DoAction(actionName, ...)`的进程内调用追到，这是二开时最容易漏看的一处。

## 6 二开指南

1. **扩展点：结算匹配严格度**——如果要按供应商/物料分别配置匹配规则，需要改造`AutoSettledINVwithAPBill`的`FirstAsync()`取规则逻辑，改成按维度查表，同时评估现有历史数据是否符合新规则（可能导致已有暂估无法自动匹配）。
2. **扩展点：费用分摊口径**——`ApportionFee`目前只支持按数量或按金额两种分摊方式，由`ProvisionalProcurementEstimates`参数二选一，如需按其他维度（如按重量、按体积）分摊，需要新增枚举值并改造`ApportionFeeMethodEmun`。
3. **开发约束（铁律）**：修改`GetSettledEstDetailByOrder`与`GetSettledEstDetailByAPBill`任一处的匹配逻辑时，必须同时检查另一处是否需要同步——两者是同一业务逻辑的两份独立实现，历史上已经出现`if(qty<=0)break`只在一处存在的不同步情况（2.4）。
4. **发票识别（OCR）功能（一句话带过）**：`PUM020_PurchaseInvoiceBusiness.cs`里的`IdentifyInvoice`/`GenerateByInvoice`/`IdentifyWriteback`（约L305-790区域）是已接入Controller的真实功能——上传发票图片→OCR服务解析关键字段→与选定采购订单/暂估单比对（`CompareVoucherAndInvoice`）→生成发票草稿供人工核对。与PUM008验收单目录下那套未接入主流程的OCR/Agent实验代码不同，本处是活跃功能，但不是本册核心机制，不展开源码细节。
5. **PUM021_AutoSettledRule维护界面**：`PUM021_AutoSettledRuleBusiness.cs`是纯基类直通的CRUD壳（无自定义校验），维护的就是T_PUD_Rule_InvoiceStock表——二开时应在此加一条"只允许存在一行"的保存校验，避免管理员误增多行造成"到底哪一行生效"的困惑（目前代码层面完全没有防呆）。

## 7 技术风险

1. **UpdateAPBill两处几乎重复实现**（PUM021_PurchaseSettledBusiness.cs L371 与 PUM025_PUSettledQueryBusiness.cs L2815附近）：核销回写公式高度相似但分别维护，改一处容易漏改另一处，属于典型的复制粘贴式重复代码风险。
2. **GetSettledEstDetailByOrder与GetSettledEstDetailByAPBill的短路判断不同步**：前者有`if(qty<=0)break`，后者没有，40路径在数量已耗尽后仍会继续遍历并加入候选暂估行，可能导致结算引擎拿到比实际需要更多的候选行。
3. **全部结算相关查询使用NOLOCK**（`With(SqlWith.NoLock)`遍布本组三个Business文件），高并发下同一供应商多张发票同时审核时，理论上存在读到未提交的暂估核销中间状态的脏读风险，暂估匹配的准确性依赖单一时刻只有一个审核动作在跑，源码层面没有额外的行锁或事务隔离保护。
4. **三币精度舍入依赖运行时查表**：`GetCurrPrecisionDicAsync`每次调用都要查货币精度配置表，本组三处（PUM020、PUM021、PUM025）各自独立调用，精度配置变更后不同入口的历史数据舍入方式可能不一致。
5. **回冲跳过阈值判断的注释与实际配置项名不符**：2.7提到的`if(int.Parse(fConVal)>2)`处注释写的是"IsAutoGenPUInvDoc"，实际读的配置项是"ProvisionalProcurementEstimates"，阅读源码时容易被注释误导去查错配置项。

## 8 跨模块影响点

- **对财务模块（APM应付）**：GenPayAble/GenPayAbleBill生成的`APM001_PayAble`是应付账款的正式来源之一（另一来源是本组冲销的`APM008_APBill`暂估应付），账期计算（月结30/60到期日）从这里开始计时，直接影响财务模块的账龄分析报表。
- **对总账模块（GLM）**：回冲单/应付单生成的凭证项（`fVoucherItemID`/`fBVoucherItemID`）是PUM021删除闸门第一条校验的依据，本组单据的凭证生成状态直接决定能否反向撤销结算。
- **对成本模块（FCM）**：结算引擎的精确匹配（按fCDate FIFO）决定了同一物料不同批次的暂估金额被哪张发票确认，间接影响存货加权平均成本计算的准确来源，但成本模块自己的加权平均计算不直接读本组单据，是通过入库单/结算后的凭证间接受影响。
- **对采购订单PUM004**：`UpdatePurOrder`（L2055-2160，本册未展开源码，逻辑与已定稿的其他回写机制一致）在发票生成应付单成功后回写订单明细的开票累计字段，是"三单匹配"闭环的最后一环。

对应《全局精髓与模块关联册》条目：暂估机制、回写机制、三单匹配、单据命名与实现职责错位（采购链收尾后填入具体编号）。

## 附录 实体速查表

**T_PUD_Purchase_Invoice（发票主表，约70字段，节选核心）**：fPurInvoiceID主键、fPurInvoiceCode单号、fBukrs公司、fPlantID工厂、fVdrID供应商、fInvoiceType发票类型、fPuTypID采购业务类型、fPurDepartID部门、fBuyerID采购员、fIsRed红字标记、fSourceNo来源单号、fPISrcType来源类型、fIsTransfer/fTargetNo抛转、fTotalNetTrAmt/fTotalTrAmt/fTotalTaxTrAmt原币三项、fTotalNetAmt/fTotalAmt/fTotalTaxAmt本币三项、fTotalSndAmt/fTotalNetSndAmt第二本币、fStatusCode/fCloseCode/fCommitCode三态、fIdentifyInvoice/fIdentifyInvoiceCode/fInvoiceTotalAmt/fPUDate识别相关、fVdrBankAccNo银行账号。

**T_PUD_Purchase_Invoice_Item（发票明细）**：fPurInvoiceItemID主键、fPurInvoiceID/fSeqNo、fProdID/fProdCode/fProdName、fQty/fBaseQty数量、fNetPrice/fPrice/fPricePer单价、fTaxRate/fTaxCode税、fNetAmt/fAmt/fTaxAmt本币、fNetTrAmt/fTrAmt/fTaxTrAmt原币、fPoItemID/fPoBillID来源订单、fSeqItemID来源暂估明细、fAccumSettNum/fAccumSettMny累计结算、fPayBillNum/fPayBillAmt累计付款、fIsAPBill是否已生成应付单、fIsUpdAmt/fIsUpdQty/fIsChkToARBill（均IsIgnore）。

**T_PUD_Purchase_Settled（结算单主表）**：fPurSettledID主键、fPurSettledCode单号、fBukrs公司、fPoDate结算日期、fVirtualSettle虚拟发票结算标记、fCurrCode/fCurrRate/fSndCurrRate币种汇率、fStatusCode/fCloseCode/fCommitCode三态。

**T_PUD_Purchase_Settled_Item（结算单明细）**：fPurSettledItemID主键、fPurSettledID、fPurInvoiceID/fPurInvoiceItemID正向发票、fRushInvoiceID/fRushInvoiceItemID冲销发票、fDocMstID/fDocItemID出入库单、fAPOrderID/fAPOrderItemID正向暂估、fRushAPOrderID/fRushAPOrderItemID冲销暂估、fRushDocMstID/fRushDocItemID冲销出入库单、fSettledRowTypeID行类型、fTrType/fSubTrType事务类型、fProdID/fProdCode等物料展示字段、fQty/fNetPrice/fPrice/fTaxRate/fNetAmt/fAmt/fTaxAmt及原币第二本币对应组、fSettledType（计算属性，IsIgnore）。

**T_PUD_Rule_InvoiceStock（结算匹配11开关）**：fInvoiceStockID主键、fBuyerSame/fSeqItemIDSame/fBatchcodeSame/fprojectSame/fQtySame/fNetPriceSame/fDeptSame/fPriceSame/fBukrsSame/fProdCodeSame/fVendorSame共11个布尔开关。
