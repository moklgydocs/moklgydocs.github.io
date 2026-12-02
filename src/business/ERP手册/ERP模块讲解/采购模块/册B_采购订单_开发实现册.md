# 采购订单 · 开发实现册

PUM004_PurchaseOrder

![采购模块功能菜单](../../ERP模块菜单图片/采购模块.png)

![采购模块业务流程图](../../流程图/采购模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《采购订单 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 主表 T_PUD_Purchase_Order

实体类：`ZURU_ERP.Base\ZURU_ERP.Base.BusinessModel\Pu\PuOrder\PUM004_PurchaseOrder.cs`。主表字段可归为七组：单据头（`fPoBillID`主键/`fPoBillCode`单号/`fPoDate`/`fPUContractNo`合同号）、组织与人员（`fBukrs`公司/`fPrDepartID`需求部门/`fPurDepartID`执行部门/`fBuyerID`采购员/`fPlantID`工厂）、供应商与结算（`fVdrID`/`fCurrCode`/`fCurrRate`/`fTermsID`付款方式/`fBankAccNo`）、状态机（`fStatusCode`/`fCloseCode`/`fCommitCode`）、金额汇总（`fTotalQty`/`fTotalNetTrAmt`/`fTotalTrAmt`/`fTotalTaxTrAmt`及本币、第二本币对应字段）、抛转四件套（`fIsTransfer`/`fToAccountID`/`fTranStatus`/`fTargetNo`）、作废确认字段组（`fIsInValid`/`fIsAffirm`及各自的操作人/时间字段）。全字段速查见附录。

注意`fBukrs`不是普通属性，源码里用私有字段`mfBukrs`包了一层setter校验：

```csharp
// PUM004_PurchaseOrder.cs L44-61
int? mfBukrs = null;
public int? fBukrs
{
    get { return mfBukrs; }
    set
    {
        if (mfBukrs != null && value == null) //20250315 yyj 采购订单保存偶尔出现 mfBukrs 为null的情况，先加个临时检查
        {
            throw new Exception("这儿有把值转fBukrs转为null,请联系开发检查");
        }
        mfBukrs = value;
    }
}
```

这是一处线上问题留下的防御性代码：曾经出现过`fBukrs`被意外置空的bug，修复方式不是找到根因，是在setter里加一道"已有值不能被清空"的断言，出现即抛异常暴露问题现场。二开时如果需要合法地清空`fBukrs`（比如批量脚本迁移），会直接撞上这个异常，需要绕过属性直接操作底层字段或数据库。

### 1.2 明细表 T_PUD_Purchase_Order_Item

实体类：`PUM004_PurchaseOrder_Item.cs`，主键`fPoItemID`。落库vs计算字段区分见附录标注列。19个累计回写字段家族：`fAccumArrvNum`到货/`fAccumStoreNum`入库/`fAccumInvoiceNum`+`fAccumInvoiceAmt`开票/`fAccumPlanBackArrvNum`预计退货/`fAccumBackArrvNum`过账退货/`fAccmReplenishmentNum`补货/`fAccumDevNum`运输(ASN)/`fAccumWastNum`途耗/`fCheckBillNum`+`fCheckBillAmt`对账/`fPayBillNum`+`fPayBillAmt`付款/`fAccmRevQty`+`fAccmRevAmt`+`fAccmRevTrAmt`核销/`fPrepaymentsNum`+`fPrepaymentsAmt`+`fPrepaymentsTrAmt`预付。

### 1.3 DTO 结构（PUM004_PurchaseOrderDTO）

主DTO下挂四个明细集合，语义完全不同，二开时最容易搞混：

```
lstItem1: List<PUM004_PurchaseOrder_Item>              主明细行
lstItem2: List<PUM004_PurchaseOrder_Terms>              付款条款明细
lstItem3: List<PUM004_PurchaseOrder_GrpItem>            分组表（前端分组展示用）
lstItem4: List<PUM004_PurchaseOrder_OutsourcingOrder>   委外发出明细（仅委外采购类型使用）
```

## 2 生命周期与源码深读

文件：`Business\PUM\PUM004_PurchaseOrder\PUM004_PurchaseOrder.Business\PUM004_PurchaseOrderBusiness.cs`（9672行，以下行号均基于此文件）。另有`PUM004_PurchaseOrderBusiness_Old.cs`——见2.6，确认为死代码，不纳入下方讲解。

### 2.1 保存校验（HandleLstItem1 / 明细行前置校验，约L480-541）

```csharp
// L497-524 节选，逐字源码
if (!item.fIsGifts.GetValueOrDefault())
{
    if (purtype.fIsZeroPrice == false)
    {
        if ((item.fPrice <= 0 || item.fNetPrice <= 0))
            return ApiResult.Failed("当前采购业务类型不支持物料0单价");
    }
    if (purtype.fIsZeroTax == false && item.fTaxRate <= 0)
        return ApiResult.Failed("当前采购业务类型不支持物料0税率");
    if (purtype.fRecType != 2 && item.fRequestDate.IsNullOrEmpty())
        return ApiResult.Failed("收货类型不为【无】时，需求日期必填");
}
else
{
    if (item.fPrice < 0 || item.fNetPrice < 0 || item.fTaxRate < 0)
        return ApiResult.Failed("赠品单价和税率不能小于0");
}
```

业务翻译：赠品行和正常行走两条不同的校验分支——正常行受采购业务类型的`fIsZeroPrice`/`fIsZeroTax`开关约束是否允许0值，赠品行则直接放宽为"不小于0"即可，因为赠品本来就该是0价0税。

```csharp
// L527-538
if (!(item.fAccumBackArrvNum <= item.fAccumArrvNum))
{
    if (!(item.fAccumBackArrvNum == 0 && item.fAccumArrvNum == 0))
        return ApiResult.Failed("累计退货数量必须小于等于累计到货数量");
}
if (!(item.fVdrConfirmQty.GetValueOrDefault() <= item.fQty))
    return ApiResult.Failed("供应商承诺数量必须小于等于行数量");
```

业务翻译：退货不能超过到货（否则退的是不存在的货），供应商承诺量不能超过订单量（否则相当于供应商承诺超卖）。

**【伪代码提炼，逐字源码见L579-603】**
```
HandleLstItem1(entity)
  取有效明细行(排除Delete) → prodList
  // GetPricing(entity, prodList) 调用已注释，见2.2，不再自动取价
  SetTaxRate(entity)                  重新计算税率（转单场景）
  SetLstItem1Data(entity)              补全明细行派生字段
  GetProdCodeAndAmount(...)            计算物料编号与金额汇总
  返回结果
```

### 2.2 取价机制：死代码化的十一要素匹配（L1530-1629）

`GetPricing`（自动回填价格）与`CheckPricing`（校验价格是否已核价）都完整实现了十一要素匹配（供应商+物料+公司+币别+采购单位+`fRefUID`+数量区间`fQtyF`~`fQtyT`+日期区间`fBegDate`~`fEndDate`+终端供应商），但两者在当前代码里的**唯一调用点均已注释**：

```csharp
// L586（HandleLstItem1内）
//await GetPricing(entity, prodList);

// L3059（Update流程内，上下文见2.6附近）
//    apiResult = await CheckPricing(model, prodIds);
```

`CheckPricing`方法体内部还留着一段被注释的失败分支：

```csharp
// L1618-1622
if (msgList.Count > 0)
{
    //apiResult.success = false;
    //apiResult.msg = $"当前{string.Join(", ", msgList)}物料未能获取到有效的价格，请先完成物料核价！";
}
else
{
    apiResult.success = true;
}
```

业务翻译：即使假设有人重新打开调用点，`CheckPricing`本身也只会永远返回`success=true`——失败分支的赋值代码被注释掉了，`msgList`收集了未核价物料清单却从未真正用它拦截保存。这是"双重停用"：调用点不通 + 方法体内部校验逻辑也已失效。结论：订单单价目前100%依赖手工录入或转单时从上游（申请单/核价单）带出的初始值，系统不会在订单侧自动刷新或强制校验价格。

### 2.3 审核（Audit，L2159-2213）

```csharp
// L2159-2213 逐字源码（骨架，省略中间校验细节）
[CusAction(nameof(AuditAop))]
public async Task<ApiResult> Audit(PUM004_PurchaseOrderDTO entity)
{
    apiResult = await CheckNotNullFormAsync(entity);
    if (!apiResult.success) return apiResult;
    apiResult = CheckPuType(entity, puType);
    if (!apiResult.success) return apiResult;
    apiResult = await _businessBase.Audit(entity);           // 基类审核：状态机切换
    if (!apiResult.success) return apiResult;
    await UpdatePoOutOrderItemDate(entity, puType);

    apiResult = await HandlePOTransToSO(entity, puType);      // ① 条件性抛转销售订单，见2.4
    if (!apiResult.success) return apiResult;

    await UpdatePurRequestQty(entity);                        // ② 回写申请单已订货数量

    apiResult = await GenSaleForecast(entity);                // ③ 生成销售预测（存储过程）
    if (!apiResult.success) return apiResult;

    apiResult = await HandleWWPurchaseOrder(entity, puType, PUM004WWEnum.Audit); // ④ 委外成本对象归集
    if (!apiResult.success) return apiResult;
    return apiResult;
}
```

四个联动动作的执行特征完全不同，二开或排障时必须区分：

| 序号 | 动作 | 触发条件 | 失败时的行为 |
|------|------|----------|--------------|
| ① | HandlePOTransToSO | fPuTypCode=="GS" 且 fTranStatus≠20 且 fTargetNo为空 且 fIsTransfer=true 且 fToAccountID有值 | 失败直接中断审核，返回"抛转失败, {msg}" |
| ② | UpdatePurRequestQty | 恒定执行 | 无失败分支（内部只是更新数据库） |
| ③ | GenSaleForecast | 恒定调用存储过程 | **失败仅status=201提示，不中断审核**："订单审核成功,销售预测单自动创建失败({msg})!" |
| ④ | HandleWWPurchaseOrder | puType.fIsWw为true才执行 | 存储过程返回非1时中断，status=201，msg为存储过程原文 |

②处的`UpdatePurRequestQty`源码：

```csharp
// L2276-2294
private async Task UpdatePurRequestQty(PUM004_PurchaseOrderDTO entity)
{
    var liPrayItemID = entity.lstItem1.Select(x => x.fPrayItemID).ToList();
    var liReqData = _businessBase.OperateServices.Db.Queryable<PurRequestItem>().With(SqlWith.NoLock)
        .Where(x => liPrayItemID.Contains(x.fPrayItemID)).ToList();
    // 原本用于计算超申请数量fOverQty的逐行循环已被整段注释（L2281-2292）
    await _businessBase.OperateServices.Db.Updateable(entity.lstItem1).ExecuteCommandAsync();
}
```

业务翻译：方法名叫"更新订单的申请单超额数量"，但计算超额数量`fOverQty`的核心循环已经被注释，当前实际执行的只有最后一行——把订单明细原样`Updateable`落库。这个方法名与实际行为已经不一致，是又一处需要靠读源码才能发现的"名不副实"。

### 2.4 抛转销售订单：一个功能两份实现，一份活一份死（L2296-2368，对照Actions/AuditAop.cs L49-108）

**Business层主流程（活的路径）**：

```csharp
// L2302-2309
private async Task<ApiResult> HandlePOTransToSO(PUM004_PurchaseOrderDTO entity, T_PUM_Purchase_Type puType)
{
    ApiResult apiResult = ApiResult.Success();
    if (!(puType != null && puType.fPuTypCode == "GS" && entity.Mst.fTranStatus != 20 && entity.Mst.fTargetNo.IsNullOrEmpty() &&
        entity.Mst.fIsTransfer == true && entity.Mst.fToAccountID.HasValue))
    {
        return apiResult;   // 条件不满足，静默跳过
    }
    // ...L2310起：更新委外发货日期、查询明细、调用CreatePuOrderAsync（L8936，完整实现约300行）
    // 成功后回写 fTranStatus=20、fTargetNo=生成的销售订单号
}
```

`CreatePuOrderAsync`（L8936起）是一个完整实现：校验来源类型（`fPoSrcType=="30"`即由销售订单抛转来的订单禁止再抛转，防止循环抛转）、查供应商的贸易伙伴关系（`GetVendorTradeIdAsync`）、查对方公司的客户档案（`GetCustAsync`/`GetCustCompanyAsync`）、组装`SDM004_SalesOrderDTO`主表与明细（`fSaTypCode="30"`公司间销售订单、`fSoSrcType="20"`）、调用销售订单Business的`Add`再`Audit`（`SystemAutoActionProps=1`跳过工作流校验直接自动审核）。**这条路径在Audit方法里是直接调用、没有注释的**。

**Actions/AuditAop.cs层的重复实现（死的路径）**：

```csharp
// Actions/AuditAop.cs L49-108，整段被注释
//if (data.Mst.fTranStatus != 20 && data.Mst.fTargetNo.IsNullOrEmpty() &&
//    data.Mst.fIsTransfer == true && data.Mst.fToAccountID.HasValue)
//{
//    ...（与CreatePuOrderAsync几乎相同的一份实现，方法体也留在同一文件L137-338）
//}
```

**结论**：这是同一个"公司间购销抛转"机制在代码库里留下的两份历史实现——一份挂在`AuditAop.After()`里已被整段注释（且这份连`fPuTypCode=="GS"`的类型判断都没有，直接看`fIsTransfer`），一份挂在主`Business.Audit()`流程里且没有任何注释，是当前唯一生效的实现。此前的知识库版本记录为"CreatePuOrderAsync代码已注释停用"，源头就是只读到了`AuditAop.cs`这一份，没有交叉核对`PUM004_PurchaseOrderBusiness.cs`主流程里同名方法在L8936的独立实现——两份代码同名但不是同一处，这正是第五章"禁止只贴代码不解释"规则要求交叉核对调用链而不能只看单一文件的原因。**这一发现已回写MASTER_PROMPT第九、十章。**

Controller侧也能找到佐证：`PUM004_PurchaseOrderController.cs`（L134-138）保留着专门的`PoTransToSo`端点，这不是一个孤立遗留接口，而是与Business层活跃路径对应的入口。

### 2.5 反审核前置检查（CheckBeforeUnAudit / CheckDownStreamOrder，L2470-2578）

```csharp
// L2531-2535
var notAllowedUnAudit = purchaseOrderItemList.Where(x =>
    x.fAccumArrvNum > 0 || x.fAccumStoreNum > 0 || x.fAccumPlanBackArrvNum > 0).ToList();
if (notAllowedUnAudit.Count > 0)
    return ApiResult.Failed("当前订单存在下游单据，请删除对应的采购验收单,采购入库单,退货通知单后再进行反审核操作");
```

```csharp
// L2480-2487
if (!entity.Mst.fTargetNo.IsNullOrEmpty() || entity.Mst.fTranStatus == 20)
    return ApiResult.Failed("当前单据属于抛转业务，不可反审核。如有错误，请点击“结案”，关闭订单。");
if (entity.Mst.fOrderAffirm.GetValueOrDefault() == 31)
    return ApiResult.Failed("订单不支持反审核操作");
```

`CheckDownStreamOrder`同时服务于反审核、删除、修改三种场景（`OperateEnum.UnApprove|Delete|Update`），按场景查询服务确认单、付款单、采购发票三张下游表，任一存在即报错并点名要求先删除哪一类下游单据（L2546-2572）。

### 2.6 改价拆行（ChangePrice / ChangeNetPrice，L3187-3378）

**【伪代码提炼，逐字源码见L3140-3378】**
```
处理价格变更明细行(model, items, editedItems)
  找出真正改价的行 changedPriceItems（fPrice或fNetPrice与原值不同）
  若没有任何行 fAccumArrvNum>0 或 fAccumPlanBackArrvNum>0 → 直接放行，无需拆行
  对每个改价行：
    若 fQty <= fAccumStoreNum → 失败："物料{code}行没有可变更数量"
    若 已产生开票/付款/预付金额 → 失败："该行物料{code}不支持改价,请检查此订单是否做过开票，付款，预付款单据"
    canNotChangeQty = fAccumStoreNum（已入库部分，价格不可动）
    canChangeQty = fQty - canNotChangeQty
    若 canChangeQty < 0 → 失败："当前行{seq}的可变更数量不足..."
    根据 fPriceFrmFlag 选择分支：
      true（含税录入）  → ChangePrice：原行保留原fPrice+canNotChangeQty，新增行用新fPrice+canChangeQty
      false（不含税录入）→ ChangeNetPrice：原行保留原fNetPrice+canNotChangeQty，新增行用新fNetPrice+canChangeQty
    新增行所有累计字段清零：fAccumArrvNum/fAccumStoreNum/fAccumWastNum/fAccmReplenishmentNum/
                          fAccumBackArrvNum/fAccumPlanBackArrvNum/fPrepaymentsAmt/fPrepaymentsNum/fPrepaymentsTrAmt
  重新排序新行的fSeqNo（从maxSeqNo继续）
```

业务翻译：这是一处纯粹的"字段搬运+条件分支"逻辑，没有独立的业务判断价值，因此按第五章规则压缩为伪代码；唯一需要逐字保留的是三条错误消息原文（已在上方给出）和`canNotChangeQty`/`canChangeQty`的计算公式，这两处直接决定拆行的数量分配是否正确。

### 2.7 死代码判定：PUM004_PurchaseOrderBusiness_Old.cs

```
grep -rn "PUM004_PurchaseOrderBusiness_Old" 全代码库
→ 只在该文件自身内部命中（class声明和构造函数声明本身也被注释掉）
```

该文件从类声明开始整体处于注释块内，没有任何其他文件引用或实例化这个类型。判定为**完全死代码**，本册所有关于PUM004业务逻辑的讲解均以`PUM004_PurchaseOrderBusiness.cs`（未加`_Old`后缀）为唯一依据，`_Old`文件不代表当前系统行为，仅作为历史演进痕迹留存，不建议二开时参考其中的实现方式。

## 3 转单机制

### 3.1 转验收到货（PUM004TransArriveFilter.cs）

```csharp
// 全文件逐字摘录
public sealed class PUM004TransArriveFilter : ITransQueryFilter
{
    public string FormCode => "PUM004_PurchaseOrder";
    public TransType TransType => TransType.TransArrive;
    public void Apply(SysSingleTableDTO dto, CommonQueryBuilder query)
    {
        if (!PUM004TransQueryHelper.IsAllowedTable(dto)) return;
        if (dto.Action != QueryAction.MstDtlQry)
        {
            query.Where(
                "EXISTS (SELECT 1 FROM T_PUD_Purchase_Order_Item XBL (NOLOCK) " +
                "WHERE A.fPoBillID=XBL.fPoBillID AND XBL.fCloseCode=0 " +
                "AND XBL.fQty+isnull(XBL.fAccmReplenishmentNum,0)>isnull(XBL.fAccumArrvNum,0)+ isnull(XBL.fAccumWastNum,0))");
            return;
        }
        query.Where(
            "A.fCloseCode=0 AND A.fQty+isnull(A.fAccmReplenishmentNum,0)>isnull(A.fAccumArrvNum,0)+isnull(A.fAccumWastNum,0)");
    }
}
```

业务翻译：主表/明细两种查询模式（列表查询用EXISTS子查询判断"这张单还有没有可转的行"，明细查询直接过滤行本身），条件完全一致：结案未关闭，且"订单量+补货量"（供给侧）大于"累计到货+累计途耗"（消耗侧）。

### 3.2 转采购发票（PUM004TransInvoiceFilter.cs）

```csharp
// 全文件逐字摘录（主表模式）
query.Where(
    $"EXISTS (SELECT 1 FROM T_PUD_Purchase_Order_Item XBL (NOLOCK) " +
    $"WHERE A.fPoBillID=XBL.fPoBillID AND XBL.fQty - ISNULL(XBL.fAccumInvoiceNum,0) > 0 " +
    $"{(fIncludeUnStock ? "AND XBL.fAccumStoreNum > 0" : "")} " +
    $"and ISNULL(XBL.fTrAmt,0) <> 0) AND A.fStatusCode = 20");
```

业务翻译：条件里没有`fCloseCode=0`，但要求`fStatusCode=20`（已审核）；`fIncludeUnStock`是一个可选叠加条件，由前端查询参数`fIncludeUnStock=0`触发，含义是"不包含未入库"——即默认可以对未入库的订单行开票（费用类/预付场景），只有勾选"排除未入库"时才叠加`fAccumStoreNum>0`。金额为0的行（如某些赠品或占位行）永远不进入可转发票列表。

### 3.3 转退货通知（PUM004TransReturnFilter.cs）

```csharp
// 全文件逐字摘录（主表模式）
query.Where(
    "EXISTS (SELECT 1 FROM T_PUD_Purchase_Order_Item XBL (NOLOCK) " +
    "WHERE A.fPoBillID=XBL.fPoBillID AND XBL.fCloseCode=0 AND XBL.fAccumStoreNum>XBL.fAccumPlanBackArrvNum )");
```

业务翻译：只有"已入库量大于已计划退货量"的行才能再发起退货通知——已经全部计划退货的部分不能重复申请退货。

### 3.4 转服务确认单（PUM004TransServiceConfirmFilter.cs）

```csharp
// 全文件逐字摘录（主表模式）
query.Where(@"EXISTS (SELECT 1 FROM T_PUD_Purchase_Order_Item XBL (NOLOCK) 
            left join T_Pub_Prod_Base prod with(nolock) on XBL.fProdID = prod.fProdID
            left join T_Pub_MatType pmt with(nolock) on prod.fMTypeCode = pmt.fMTypeCode
            left join T_Pub_MatType_Valuation pmtv with(nolock) on pmt.fMTypeID = pmtv.fMTypeID
            WHERE pmtv.fIsUpdQty = 0 and A.fPoBillID=XBL.fPoBillID AND XBL.fCloseCode=0 and A.fBukrs= pmtv.fBukrs
            AND XBL.fQty-isnull(XBL.fAccumArrvNum,0)>0)");
```

业务翻译：三层JOIN定位到物料的"计价方式"（`T_Pub_MatType_Valuation.fIsUpdQty`），只有`fIsUpdQty=0`（不更新数量，即服务类/费用类物料）且未全部到货的行，才出现在服务确认单的可选列表里——实物类物料（`fIsUpdQty=1`）永远不会出现在这条转单路径。明细查询模式下还额外调用`ApplyDetailFieldOverride()`把前端展示的`fQty`字段来源改写为`a.fQty-a.fAccumArrvNum`（即展示"剩余未到货量"而不是原始订单量）。

### 3.5 字段映射与转单条件业务翻译速查

| 转单方向 | 目标表 | 核心判断字段 |
|----------|--------|--------------|
| →验收到货 | T_PUD_Arrive_Order（PUM008） | fQty+fAccmReplenishmentNum vs fAccumArrvNum+fAccumWastNum |
| →采购发票 | T_PUD_Purchase_Invoice（PUM020） | fQty-fAccumInvoiceNum>0 且 fTrAmt≠0，可选叠加fAccumStoreNum>0 |
| →退货通知 | T_PUD_Purchase_Return（PUM014） | fAccumStoreNum vs fAccumPlanBackArrvNum |
| →服务确认单 | ServiceConfirm | fQty-fAccumArrvNum>0 且 物料fIsUpdQty=0 |

## 4 审核联动全景

| 联动动作 | 存储过程/方法 | 启停状态 | 失败处理 |
|----------|----------------|----------|----------|
| 抛转销售订单 | HandlePOTransToSO→CreatePuOrderAsync | **条件性启用**（fPuTypCode=="GS"等四条件） | 中断审核 |
| 回写申请单订货量 | UpdatePurRequestQty | 启用，但内部超额计算逻辑已注释 | 无失败分支 |
| 生成销售预测 | 存储过程SDM_CreateFcstSO_PurOrder | 启用 | 仅提示不中断（201） |
| 委外成本对象归集 | 存储过程Sp_Co_FP_WOrder_AuditOper | 仅委外类型（fIsWw=true）启用 | 中断审核（201） |
| 十一要素自动取价 | GetPricing/CheckPricing | **已完全停用**（调用点均注释） | 不适用 |
| Actions/AuditAop.cs内的抛转销售副本 | CreatePuOrderAsync（AuditAop内） | **已停用**（整段注释） | 不适用 |

## 5 Controller与DoAction端点表

文件：`PUM004_PurchaseOrderController.cs`。基础CRUD（Add/Update/Delete/Audit/UnAudit/Close/UnClose/Post/UnPost/Change）走`InitController<T>`基类标准路由，均带`[DistributedLock(Key = "{path}:{fUserID}:{entity.Mst.fPoBillID}")]`——同一用户对同一订单的并发请求会被分布式锁串行化，防止双击提交产生重复数据。

| 端点 | 业务含义 |
|------|----------|
| HandelSelectProd | 选择物料后按供应商+物料带出料号相关数据（开窗回填） |
| GetAmt | 计算行/主表金额汇总 |
| GetExchange | 获取汇率（`[SkipPermissionCheck]`免权限校验，供开窗组件调用） |
| TransferOrder | 通用转单入口，按`entity.fAction`路由到具体转单逻辑 |
| TransOrderToArrive | 采购订单转验收到货单专用入口 |
| BomExpand | BOM展开（委外/成套采购场景） |
| GetTransAccount | 获取可抛转的目标账套列表（公司间购销用） |
| PoTransToSo | 采购订单抛转为销售订单——对应2.4节的活跃机制入口 |
| CheckDelDate | 需求日期有效性校验 |
| GetTerms | 获取付款条款模板 |
| GetProdAndAmount | 一次性获取物料信息与金额（合并接口，减少前端往返） |
| UpdateProdAndAmount | 特殊更新场景，固定路由到`Item\|\|SpecialUpdate`动作 |
| CollectDrawing | 采集图纸文件，路由到`Item\|\|AcquireDrawings` |
| SendWeChatMsg / ScheculeSendWeChatMsg | 手动/自动发送到货提醒的企业微信通知 |
| TermsQuery | 条款模板查询（走`business.TermsQuery`而非DoAction） |
| Payment | 付款相关按钮动作 |
| TransOrderQuery / TransOrderQueryCommon | 转单查询（前者走`TransOrderQueryCommon`封装，后者直接走`TransOrderQuery`——两个方法名互相指向对方，命名有混淆风险，二开需谨慎） |
| GetUnAuditPO | 获取未审核订单列表，固定路由到`"GetUnAuditPO"`动作 |
| SaveTransferItemsAsync | 采购订单编辑页内直接承接"申请转订单"的保存动作 |

## 6 二开指南

**扩展点清单**：
- 十一要素自动取价（`GetPricing`/`CheckPricing`）目前是完整实现但调用点被注释，若业务重新需要"未核价禁止下单"的强控制，可以直接取消两处注释并补回`CheckPricing`内被注释的失败赋值语句——不需要重写匹配逻辑。
- 委外相关联动（`HandleWWPurchaseOrder`）以`puType.fIsWw`为唯一入口开关，新增委外子类型不需要改这段代码，只需要在采购业务类型维护表里配置。
- 转单过滤器均实现`ITransQueryFilter`接口，新增一条转单路径（如"转委外入库"）应遵循同样的接口约定新增一个`PUM004TransXxxFilter.cs`，不要在现有四个文件里塞入新的`if`分支。

**开发约束（铁律）**：
- `fBukrs`的setter带有防空断言（1.1节），批量数据脚本涉及订单公司字段迁移时不能直接走实体属性赋值，需要绕过属性或走原生SQL。
- 改价拆行（2.6节）产生的新增行，`fPoItemID`必须为`null`交由数据库自增，不能手工指定，否则会与`Adapt`克隆出来的原ID冲突。
- 四条转单过滤器的SQL都直接拼接`A.`/`XBL.`别名，新增过滤条件时必须确认别名与`CommonQueryBuilder`当前查询上下文的表别名一致，否则会在运行时报SQL语法错误而不是逻辑错误，排查成本更高。

## 7 技术风险

- **全表NOLOCK读**：几乎所有查询都带`.With(SqlWith.NoLock)`，包括审核联动里判断供应商贸易伙伴、客户档案的查询——高并发下存在读到未提交脏数据的窗口，公司间购销这类跨账套写入场景一旦脏读会导致生成的销售订单信息与实际供应商配置不一致。
- **委外存储过程的错误信息透传**：`Sp_Co_FP_WOrder_AuditOper`失败时直接把存储过程返回的`Msg`拼进`apiResult.msg`返回给前端，如果存储过程内部报错信息包含技术细节（如约束名、表名），会直接暴露给业务用户。
- **精度**：主表/明细均分别维护原币、本币、第二本币金额字段（`fTotalTrAmt`/`fTotalAmt`/`fTotalSndAmt`及税额对应字段），二开新增金额字段时必须同时补齐三套，遗漏第二本币字段在多币别账套下会导致报表汇总缺口。
- **同名方法跨文件重复实现**（2.4节）：`CreatePuOrderAsync`在`PUM004_PurchaseOrderBusiness.cs`和`Actions/AuditAop.cs`各有一份几乎相同的实现，其中一份是死代码。这种"复制一份再改"的历史遗留模式在这个代码库里不是孤例，二开前必须先确认自己改的是不是那份真正被调用的实现。

## 8 跨模块影响点

- **PUM007采购申请**：订单审核回写申请单已订货数量（`UpdatePurRequestQty`，尽管超额计算逻辑已失效），删除订单会冲销回写并恢复申请单结案状态（沿用第一组"采购申请询价与核价"册已记录的机制）。
- **SDM004销售订单**：公司间购销场景下，订单审核会**实时创建并自动审核**一张对方账套的销售订单（2.4节）——这是采购模块对销售模块产生写入型影响的唯一活跃通道，二开涉及销售订单校验规则变更时需要同步评估这条自动创建路径是否受影响。
- **PUM008验收到货 / PUM020采购发票 / PUM014退货通知 / 服务确认单**：四条转单过滤器（第3章）是下游四类单据"能看到哪些订单行"的唯一网关，改动订单明细的累计字段计算方式，会直接改变这四类下游单据的可选数据范围。
- **委外链（PPM生产/成本）**：`fIsWw`委外类型订单审核触发`Sp_Co_FP_WOrder_AuditOper`，在生产成本归集维度插入记录——委外链的完整讲解留给后续单独一册，本册只标注这一挂钩点。
- **应付管理（APM）**：反审核前置检查会查询`APM003_PayBillItem`（付款单明细）阻断反审核；订单本身不产生分录，但为下游暂估应付提供价格基准（详见册A第2.9节）。

## 附录 实体速查表

### T_PUD_Purchase_Order（主表，节选自实体类注释，完整定义见源码文件本身）

| 字段 | 中文注释 | 落库/IsIgnore |
|------|----------|----------------|
| fPoBillID | 订单ID | 落库（主键） |
| fPoBillCode | 订单号 | 落库 |
| fPUContractNo | 采购合同编号 | 落库 |
| fPoDate | 订单日期 | 落库 |
| fBukrs | 采购集团/公司 | 落库（自定义setter，见2.1节） |
| fRequestBuyerID | 需求人员ID | 落库 |
| fRequestBuyerCode/Name | 需求人员编号/名称 | IsIgnore |
| fPlantID | 工厂ID | 落库 |
| fPlantCode/Name | 需求工厂编号/名称 | IsIgnore |
| fPrDepartID | 采购需求部门ID | 落库 |
| fPrDepartCode/Name | 采购需求部门编号/名称 | IsIgnore |
| fPuTypID | 采购类型ID | 落库 |
| fPuTypCode/Name | 采购业务类型/描述 | IsIgnore |
| fVdrID | 供应商ID | 落库 |
| fVdrCode | 供应商编号 | IsIgnore |
| fVdrName | 供应商名称 | 落库 |
| fBuyerID/Code/Name | 采购员ID/编号/名称 | 落库 |
| fPurDepartID | 采购执行部门ID | 落库 |
| fPurDepartCode/Name | 采购部门编号/名称 | IsIgnore |
| fCurrCode | 币别 | 落库 |
| fCurrName | 币别名称 | IsIgnore |
| fRecordID/fBankAccNo | 银行账号 | 落库 |
| fTermsID | 付款方式ID | 落库 |
| fTermsCode/Name | 付款方式编号/名称 | IsIgnore |
| fAuxItemID/fAuxTypeID | 类别ID | 落库 |
| fAuxItemCode/Name | 结算方式编号/名称 | IsIgnore |
| fCurrRate | 汇率 | 落库 |
| fSndCurrRate | 汇率(第二本币) | 落库 |
| fPoSrcType | 来源类型 | 落库 |
| fSourceNo | 来源单号 | 落库 |
| fCustID/Code/Name | 收货客户 | 落库/IsIgnore |
| fRptCode/Name | 报表代号/名称 | 落库/IsIgnore |
| fRemark | 备注 | 落库 |
| fStatus/fStatusCode | 审核状态 | 落库 |
| fCloseCode/fClose | 结案状态代码/描述 | 落库（见2.7章结案汇总机制） |
| fCommitCode/fCommit | 提交状态代码/描述 | 落库 |
| fCreatorID/fCreator/fCDate | 录入人/时间 | 落库 |
| fModifierID/fModifier/fModiDate | 修改人/时间 | 落库 |
| fCommitID/fCommitNa/fCommitDate | 提交人/时间 | 落库 |
| fApproverID/fApprover/fAppDate | 审核人/时间 | 落库 |
| fCloseID/fCloseNa/fCloseDate | 结案人/时间 | 落库 |
| fTotalQty | 订单总数量 | 落库 |
| fTotalNetTrAmt/fTotalTrAmt/fTotalTaxTrAmt | 未税/含税/税额(原币) | 落库 |
| fTotalNetAmt/fTotalAmt/fTotalTaxAmt | 未税/含税/税额(本币) | 落库 |
| fTotalNetSndAmt/fTotalSndAmt | 未税/含税总额(第二本币) | 落库 |
| fToAccountID/fAccountName | 抛转账套 | 落库/IsIgnore |
| fIsTransfer/fTranStatus/fTargetNo | 抛转标志/状态/单号 | 落库（见2.3、4.4节） |
| fIsArchived/fArchivedNote | 归档标志/备注 | 落库 |
| fIsStamped | 是否盖章 | 落库 |
| fFileFromPath/fFileToPath | 文件路径 | 落库 |
| fPrintCount/fFileGetFrq | 打印/图纸获取次数 | 落库 |
| fAttach/fAttachNumber | 附件/附件数 | 落库 |
| fIsCancel/fCancelNote | 作废标志/原因 | 落库 |
| fOrderAffirm/fAffirmManID | 确认标志/确认人（见5.2反审核闸门） | 落库 |
| fVersionNo | 版本号 | 落库 |
| fTaxRate/fTaxRateflag | 税率/税率标记 | IsIgnore |
| fIsPricing | 是否取价 | IsIgnore |
| fBankName/fContact/fVdrTel/fVdrFax/fVdrEmail | 供应商联系信息 | 落库 |
| fVdrBankName/fVdrBankAccNo/fVdrContactCode | 供应商银行/联系人编码 | 落库 |
| fIsSample | 是否样品 | IsIgnore |
| fIsInValid/fInValidID/fInValider/fInValidDate | 作废相关字段组 | 落库 |
| fIsAffirm/fAffirmID/fAffirmer/fAffirmDate | 确认相关字段组 | 落库 |

### T_PUD_Purchase_Order_Item（明细表，节选）

| 字段 | 中文注释 | 落库/IsIgnore |
|------|----------|----------------|
| fPoBillID/fPoItemID | 订单ID/订单细表ID（主键） | 落库 |
| fPrayItemID | 申请单行ID | 落库 |
| fSeqNo | 序号 | 落库 |
| fMTypeID/fMTypeName | 类型ID/名称 | 落库 |
| fKindID | 物料类别ID | 落库 |
| fKindCode/Name | 类别编号/名称 | IsIgnore |
| fProdID/fProdCode | 物料ID/编号 | 落库 |
| fXProdCode | （历史误记为"供应商货号"，实际落库的是fVdrProdCode，此字段IsIgnore不落库） | IsIgnore |
| fProdName/_En/fProdDesc/_En | 物料名称/描述（中英） | 落库 |
| fIsNeedSN | 序列号管理 | IsIgnore |
| fBrandCode | 品牌编号 | 落库 |
| fUnitCode | 采购单位 | 落库 |
| fIsGifts | 是否赠品 | 落库 |
| fBaseQty/fQty | 数量(基本单位)/数量 | 落库 |
| fNetPrice/fBaseNetPrice/fPrice/fPricePer | 不含税/含税单价及价格单位 | 落库 |
| fTaxRate/fTaxCode | 税率%/税率编号 | 落库 |
| fTaxDesc | 税率描述 | IsIgnore |
| fNetAmt/fAmt/fTaxAmt | 未税/含税/税额(本币) | 落库 |
| fNetTrAmt/fTrAmt/fTaxTrAmt | 未税/含税/税额(原币) | 落库 |
| fLocID/Code/Name | 仓库 | 落库/IsIgnore |
| fRefUID | 关联UID（核价匹配要素之一） | 落库 |
| fPurTypeCode | 采购类型 | IsIgnore |
| fRefCode/fLocAddress | 项目号/仓库地址 | 落库 |
| fProjectName | 项目名称 | IsIgnore |
| fMPQ/fMOQ | 最小包装量/最小订货量 | 落库 |
| fPRRemark | 申请单行备注 | 落库 |
| fCBomID | 客户BomID | 落库 |
| fEndVendor | 终端供应商（核价匹配要素之一） | 落库 |
| fAccumArrvNum/fAccumStoreNum/fAccumInvoiceNum | 累计到货/入库/开票主数量 | 落库 |
| fAccumPlanBackArrvNum/fAccmReplenishmentNum | 累计预计退货/累计补货 | 落库 |
| fAccumInvoiceAmt | 累计开票金额(本币) | 落库 |
| fCheckBillNum/fCheckBillAmt | 累计对账数量/金额 | 落库 |
| fPayBillNum/fPayBillAmt | 累计付款数量/金额 | 落库 |
| fAccmRevAmt/fAccmRevQty/fAccmRevTrAmt | 累计核销金额/数量/原币金额 | 落库 |
| fSalesOrderNo/fSalesOrderItemID/fSalesOrderSeqNo | 销售单号/细表ID/序号 | 落库 |
| fShipType | 贸易条款 | 落库 |
| fAuxItemCode/Name | 贸易条款编号/名称 | IsIgnore |
| fRequestDate/fDelDate/fAlertDate | 需求/交货/提醒日期 | 落库 |
| fPurCycle | 采购周期(天) | 落库 |
| fVdrConfirmQty/fVdrConfirmDate | 供应商承诺数量/日期 | 落库 |
| fVdrProdCode/Name/_En/Desc/_En/Spec/SpecPara | 供应商物料编号/名称/描述/规格（真实落库字段） | 落库 |
| fItemRemark | 备注 | 落库 |
| fCloseCode/fClose/fCloseID/fCloseNa/fCloseDate | 结案相关字段组 | 落库 |
| fSourceNo/fSourceOrderSeqNo | 来源单号/来源单序号 | 落库 |
| fBaseUnitQty/fUnitQty | 单位数量分子/基本单位数量 | 落库 |
| fAuxUnitQty | 辅助单位数量 | IsIgnore |
| fBasePrice | 含税单价(基本单位) | 落库 |
| fSndAmt/fNetSndAmt/fTaxSndAmt | 含税/未税/税额(第二本币) | 落库 |
| fAccumBackArrvNum | 累计过账退货数量 | 落库 |
| fPriceFrmFlag | 单价录入标志(0不含税/1含税，见2.6拆行分支) | 落库 |
| fProdTaxRate | 物料税率 | IsIgnore |
| fSuggestVdrID | 建议供应商 | 落库 |
| fAccumDevNum/fAccumWastNum | 累计运输(ASN)/累计途耗 | 落库 |
| fPrepaymentsAmt/fPrepaymentsNum/fPrepaymentsTrAmt | 累计预付金额/数量/原币金额 | 落库 |
| fArrivaDate | 到货日期 | 落库 |
| fBomID/fVersion | BOMID/BOM版本 | 落库 |
| fIsPDF/fIsDWG/fIsSTEP | 图纸文件标志 | 落库 |
| fProdSpec/fDesignVersion/fBrandName/fCrowNo | 规格/版本号/品牌/时间戳序号 | 落库 |
| fPlanMode | 计划模式 | 落库 |
| fIsRM | 是否原料 | IsIgnore |
| fPuTypItemID | 采购业务类型 | 落库 |
| fPriceByHand | 0取核价/1手工算 | IsIgnore（不落库，见册A2.5、历史教训） |
| fPlanOrderID/fPlanOrderNo | 计划单号 | 落库 |
| fOverQty/fOverRemainQty | 超申请/剩余通用数量 | IsIgnore |
| fShldate | 供应商物料保质期 | 落库 |
| fIsInValid/fIsAffirm及相关字段组 | 作废/确认字段组 | 落库 |
| fIsWeCom | 是否发送过企业微信通知 | 落库 |
