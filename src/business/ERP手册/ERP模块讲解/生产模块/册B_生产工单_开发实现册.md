# 生产工单 · 开发实现册

PPM001_WorkOrder ｜ PPM001_WorkOrderMulti ｜ PPM050_WorkOrderChange

![生产模块功能菜单](../../ERP模块菜单图片/生产模块.png)

![生产模块业务流程图](../../流程图/生产模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《生产工单 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 PPM001_WorkOrder（简单工单，表`T_PPD_Work_Order`）

源码：`ZURU_ERP.Base.BusinessModel/PPM/WorkOrder/PPM001_WorkOrder.cs`。**这张表与委外工单PPM002_OutWorkOrder共享**（事实库已验证，`fVdrID`有值即为委外）。

关键落库字段（非IsIgnore）：`fWOrderID`（PK）、`fBukrs`、`fPlanOrderID`、`fVdrID`（委外供应商，共表判定字段）、`fPWOrderID`/`fPWOrderNo`（父工单）、`fWOrderNo`、`fDate`、`fWOrderTypeID`、`fWoTypeID`、`fWoSrcType`（"10"/"20"/"60"）、`fSalesOrderNo`/`fSalesSeqNo`/`fSalesOrderID`（需求穿透-订单）、`fSFOrderID`/`fSFOrderNo`/`fSFSeqNo`（需求穿透-预测）、`fRefUID`、`fUnitCode`、`fPurTypeCode`、`fRefCode`、`fPlanStartDate`/`fPlanFinishDate`、`fQty`、`fWipFishMaxQty`/`fWipFishMinQty`/`fWipCoverRate`/`fWipLessRate`、`fIsPlanConfirmed`/`fPlanConfirmerID`/`fPlanConfirmDate`、`fIsConfirm`/`fConfirmerID`/`fConfirmDate`/`fStartDate`/`fIsStartFlag`、`fIsSuspend`/`fSuspUserID`/`fSuspDate`、`fCloseCode`/`fClose`、`fWorkShop`、`fProdID`、`fRouteID`、`fStatusCode`、`fBomID`、`fFinishQty`/`fPassQty`/`fBackQty`/`fLostQty`/`fForItemQty`/`fScrapQty`（各类数量，基本单位版本以`fBase`前缀对应）、`fIsMrp`、`fPlanMode`（MTO/MTS/MTR/MTP）、`fIsCancel`、`fIsFinClosed`（财务结算标志）、`fIsMrpClosed`、`fIsMRPLockFlag`、`fSourceNo`/`fSourceSeq`（通用来源单号，配合`fWoSrcType`判定含义）、`fPlanOrderNo`/`fMtoNo`（MRP追溯）、`fMouldAssNo`（分模表编号）。

`fProdCode`/`fProdName`/`fBomCode`/`fBukName`等均为`[SugarColumn(IsIgnore=true)]`计算字段，不落库，仅查询时JOIN带出。

### 1.2 PPM001_WorkOrderMulti（多工序工单，表`T_PPD_Work_Order_Master`/`T_PPD_Work_Order_Item`/`T_PPD_Work_Order_Status`）

源码：`ZURU_ERP.Base.BusinessModel/PPM/WorkOrderMulti/`下`PPM_WorkOrderMulti.cs`（映射`T_PPD_Work_Order_Master`）、`PPM_WorkOrderMulti_Item.cs`（映射`T_PPD_Work_Order_Item`）、`PPM_WorkOrderMulti_Status.cs`（映射`T_PPD_Work_Order_Status`，工序执行状态，主键含`fWOrderID+fWOrdSeqNo+fRouteID+fSeqNo`）。**注意同目录下还有`PPM001_WorkOrderMulti.cs`/`PPM001_WorkOrderMulti_Item.cs`两个类映射同样的表名**——这是本系统"同一张表多份C#声明"惯例（此前PurchaseRet.cs/SDM004_SalesOrder.cs等已多次出现）的又一实例，Business层实际使用的是不带`PPM001_`前缀的`PPM_WorkOrderMulti`系列（见`PPM001_WorkOrderMultiBusiness.cs`引用）。

明细关键字段：`fWOrderItemID`（PK）、`fWOrderID`、`fWOrdSeqNo`（行号）、`fRouteID`（工艺路线）、`fProdID`、`fRefUID`、`fMouldAssNo`、`fIsConfirm`/`fIsSuspend`/`fIsCancel`（行级三态，与主表同名字段独立）、`fSourceNo`/`fSourceSeq`（行级来源单号）、`fPlanStartDate`/`fPlanFinishDate`（行级计划日期）、`fWIssueNo`（回写的领料单号）。

### 1.3 PPM050_WorkOrderChange（工单变更单，表`T_PPD_Work_OrderChg_Master`+明细`WorkOrderChange_Item`）

主表关键字段：`fWOrderChgID`（PK）、`fBukrs`、`fWOrderChgNo`、`fDate`、`fWOrderNo`（关联的`PPM_WorkOrderMulti`工单号，**不支持简单工单PPM001_WorkOrder**）、`fChgType`（1变更工艺/2生产退工艺）、`fWorkShop`/`fWorkShopNew`（原/新车间）、`fRemark`/`fRemarkNew`、`fStatusCode`/`fStatus`、`fCommitCode`。明细`lstItem1`导航到`WorkOrderChange_Item`（`fWOrderChgID`外键），承载具体每个工单行的变更前后值。

## 2 生命周期与源码深读

### 2.1 PPM001_WorkOrder.Audit——一次调用完成BOM展开+三方联动

`Business/PPM/PPM001_WorkOrder/PPM001_WorkOrder.Business/PPM001_WorkOrderBusiness.cs` L160-981。核心判断逻辑（逐字保留）：

```
// L189-196：模具BOM隔离
var isMouldOrder = _dal.Db.Queryable<T_Pub_CustBom>().With(SqlWith.NoLock)
    .Any(o => o.fCBomID == workOrder.fBomID && o.fBomType == 6);
if (isMouldOrder)
{
    result.success = false;
    result.msg = _localizer["PPM001_MouldOrder_NotallowedAudit"];
    return result;
}
```

```
// L362-369：BOM有效性校验（审核前置闸门）
var msg = GetLocalizerByBOM();  // 内部检查 fIsDel/fStatusCode==0/fEnable
if (msg.Length > 0)
{
    result.success = false;
    result.msg = msg;
    return result;
}
```

【伪代码提炼，逐字源码见L391-470】
```
Audit(entity)
  生成本工单的领料单主表(WorkIssueCommon.AddWorkIssueMaster) → Add到PPM013
  若存在委外明细(subPRDetails) → 按fBuyerID分组 → 逐组Add采购申请(PUM007)
  若存在下级工单(subWorkOrderList) → 批量Insert → 回填父子fPWOrderID关系
  若尚未计划确认 → 置fIsPlanConfirmed=true并记录确认人/时间
  更新物料替代明细的已选数量
  调用_businessBase.Audit(entity) 完成状态落地
  返回result
```

净需求计算方法`GetRequireQty`（L573-739）是本方法内嵌的局部函数，依次扣减：本级BOM用量比例→损耗率→现有库存→加安全库存→预计入库和已分配量（考虑销售订单/工单/工单用料/MRP计划订单/采购申请/采购订单六类在途来源逐一扣减/累加），公式链路完整保留在源码里，讲解时不做简化。

### 2.2 PPM001_WorkOrder.UnAudit——闸门在领料单状态，不在工单本身

```
// L1006-1017
int? fStatusCode = -1;
var issueMaster = await _dal.Db.Queryable<T_PPD_Work_Issue_Master>().With(SqlWith.NoLock)
    .Where(o => o.fWOrderID == entity.Mst.fWOrderID).FirstAsync();
if (issueMaster != null) fStatusCode = issueMaster.fStatusCode;
if (fStatusCode == 20 || entity.Mst?.fIsConfirm == true)
{
    result.success = false;
    result.msg = _businessBase.OperateServices._localizer["PPM001_Check_ConfirmOrAppro"];
    return result;
}
```
反审核成功后**物理删除**已生成的领料单主表/明细（`Deleteable<T_PPD_Work_Issue_Master/Item>`，L1024-1025），不是逻辑标记。

### 2.3 DoAction("DoOperation")——真正的状态机不在Audit/Post，在这里

`PPM001_WorkOrderBusiness.cs` L1306-1421。六个分支对应计划确认/反计划确认/下达/反下达/挂起/反挂起，逐一直接`Updateable(workOrder).UpdateColumns(...)`更新对应字段组，不经过`_businessBase`的标准生命周期方法。**Post/UnPost/Enable/UnEnable/Close（部分）/UnClose在本类里全部是"在这里添加你的代码..."的空壳直通**（L1056-1113），唯一有真实校验的例外是`Close`（L1121-1154，检查完工数/欠收下限/在制品数）。

### 2.4 PPM001_WorkOrderMulti——独立的Audit实现，联动费更多下游

`Business/PPM/PPM001_WorkOrderMulti/PPM001_WorkOrderMulti.Business/PPM001_WorkOrderMultiBusiness.cs` L465-574。委托`WorkOrderAuditCommon`类做校验和BOM展开，关键分支：

```
// L501-527：无BOM物料的特殊处理（仅委外来源fWoSrcType=="30"时生效）
if (item.fBomID == 0 || item.fBomID == null && param.ifnotBom.Equals("true"))
{
    isNotBom = true;
    if (param.workOrder.fWoSrcType == "30") { ... 按计划路线生成用料单 ... }
    continue;
}
```

审核后调用`InsertIssueList`（L625-665）批量生成领料单并**回写工单行的`fWIssueNo`**——注意插入前先调`BaseOperateHelper.GenerateNewReceiptNos(db,"PP13A",...)`生成单号，单号生成和数据插入是两步，不是数据库自增。

### 2.5 PPM001_WorkOrderMulti的"变更工艺/生产退工艺"——DoAction直接生成PPM050

```
// L1808-1817（ChangeProcess，fChgType=1）与 L1791-1800（ProductionReworkProcess，fChgType=2）
private async Task<ApiResult> ChangeProcess(object o)
{
    var processDto = o as ProcessDto;
    if (processDto == null || processDto.param.Count == 0)
        return ApiResult.Failed($"参数错误, 工单不能为空!");
    WorkOrderChangeCommon workOrderChangeCommon = new WorkOrderChangeCommon();
    return await workOrderChangeCommon.GenerateWochangeAsync(processDto, 1);
}
```
这两个DoAction是PPM050变更单最主要的生成入口——业务上"变更工艺"和"生产退工艺"从`PPM001_WorkOrderMulti`界面触发，落到`WorkOrderChangeCommon.GenerateWochangeAsync`统一构造变更单记录，`fChgType`区分场景。

### 2.6 PPM050_WorkOrderChange.Audit——"下发"的真实实现

`Business/PPM/PPM050_WorkOrderChange/PPM050_WorkOrderChange.Business/PPM050_WorkOrderChangeBusiness.cs` L83-246。

```
// L86-96：下发主流程
var mst = entity.Mst; mst.lstItem1 = entity.lstItem1;
var result = await workOrderChangeCommon.WoChangeHandle(mst);
if (!result.success) return result;
result = await _businessBase.Audit(entity);
```

`WoChangeHandle`（`ZURU_ERP.Base.BusinessCommon/PPM/WorkOrderChangeCommon.cs` L303起）内部对工单主表/明细/工序状态/路线用料记录逐一执行：

【伪代码提炼，逐字源码见WorkOrderChangeCommon.cs L397-464】
```
WoChangeHandle(变更单列表)
  更新变更单明细的行号映射(UpdateColumns fWOrderSeqNo)
  Updateable(工单主表) → UpdateColumns(变更涉及的字段，如fWorkShop)
  Updateable(工单明细) → UpdateColumns(对应变更字段)
  Updateable(工序状态) → UpdateColumns(重新计算的计划日期)
  Updateable(路线用料记录) → UpdateColumns(...)
  Updateable/Deleteable(工单明细，针对新增/删除行) → 按fIsAddNew/fIsDel标记处理
```
**这是直接覆盖写，不是新建版本**——变更前后的对照信息只存在于变更单自己的主表字段（如`fWorkShop`/`fWorkShopNew`），工单表任何时刻查到的都是最新值。

Audit成功后，代码额外查询构造`T_Co_FP_WOrder_Dimensions`（工单成本维度，新增行`fIsAddNew==true`时插入，L100-136）与`T_Co_FP_ProdOrder_Type`（生产订单类型维度，L149-229）、对删除行（`fIsDel==true`）的维度记录做**停用**（`fEnable=false`，L237-242）而非物理删除——这是工单变更联动到成本模块（FCM）的具体落地点，讲成本模块时会需要回指本节。

### 2.7 PPM050_WorkOrderChange.UnAudit——真正的、无条件的后端硬拦截

```
// L254-262，全文
public async Task<ApiResult> UnAudit(PPM050_WorkOrderChangeDTO entity)
{
    ApiResult result = new ApiResult() { success = false };
    result.msg = _businessBase.OperateServices._localizer["PPM050.UnAudit.Not.Allowed"];
    return result;
    //return await _businessBase.UnAudit(entity);
}
```
方法体第一行就返回失败，连基类的`UnAudit`调用都被注释掉——**没有任何前端权限位模糊性，这是本系统里少见的"代码本身就是红线"的例子**，可作为范式5"后端硬拦截"的教科书级案例（对照PUM003/SDM002那种"权限位伪装成禁止"）。

## 3 转单机制

### 3.1 PPM001_WorkOrder.Audit → PPM013领料单（下推，非选单）

审核时`WorkIssueCommon.AddWorkIssueMaster(workOrder, nowDate)`直接构造领料单主表对象，调用`_businessBaseIssue.Add(entityMst)`——是代码直接组装并调用Add，不是前端"选单"界面操作，字段映射发生在`WorkIssueCommon`内部（本册不展开PPM013自身机制，留给未来的"工单领料与消耗"专册）。

### 3.2 PPM001_WorkOrder.Audit → PUM007采购申请（委外/外购分支）

```
// L742-773：AddPrOrderMaster局部函数节选
request_Master.fPRSrcType = "2";           // 申请来源=2（工单）
request_Master.fSourceNo = workOrder.fWOrderNo;  // 来源单号=工单号
request_Master.fRemark = "工单审核生成";
```
按`fBuyerID`分组，每组独立Add一张采购申请，`fSourceNo`回指工单号，是需求穿透链路上"从采购申请反查是哪个工单触发"的关键字段。

### 3.3 PPM001_WorkOrderMulti → PPM050（DoAction主动生成，非转单选单）

见2.5，`GenerateWochangeAsync(processDto, fChgType)`按`fChgType`（1/2）构造变更单草稿，用户在界面上补充变更内容后保存审核。

## 4 审核联动全景

| 触发单据 | 动作 | 联动效果 | 启停状态 |
|----------|------|----------|----------|
| PPM001_WorkOrder | Audit | 生成领料单PPM013 | 活跃 |
| PPM001_WorkOrder | Audit | 委外/外购件生成采购申请PUM007 | 活跃 |
| PPM001_WorkOrder | Audit | 展开生成下级工单 | 活跃（需系统参数CreateSubWorkOrder=1） |
| PPM001_WorkOrder | Audit/Update/Delete | 回写销售订单fPlanQty或预测fMakeQty（全量重算覆盖） | 活跃 |
| PPM001_WorkOrder | UnAudit | 物理删除已生成的领料单主表/明细 | 活跃 |
| PPM001_WorkOrderMulti | Audit | 生成领料单+回写工单行fWIssueNo | 活跃 |
| PPM001_WorkOrderMulti | ChangeProcess/ProductionReworkProcess（DoAction） | 生成PPM050变更单草稿 | 活跃 |
| PPM050_WorkOrderChange | Audit | 直接覆盖写回工单主表/明细/工序状态 | 活跃 |
| PPM050_WorkOrderChange | Audit（新增行） | 生成成本维度记录T_Co_FP_WOrder_Dimensions/T_Co_FP_ProdOrder_Type | 活跃 |
| PPM050_WorkOrderChange | Audit（删除行） | 停用（非删除）对应成本维度记录 | 活跃 |
| PPM050_WorkOrderChange | UnAudit | 无条件拒绝，硬编码返回失败 | **禁止，永久** |

## 5 Controller与DoAction端点表

| Controller | 标准CRUD | 自定义DoAction |
|------------|----------|----------------|
| PPM001_WorkOrderController | Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Close/UnClose/Import/Export/CommonQuery | `CalPlanDate`（按开工/完工日一方反算另一方）、`DoOperation`（计划确认/下达/挂起及其反操作）、`GetWipFishQty`（按超收/欠收比例算完工上下限）、`CommonUpdate`（模块参数配置） |
| PPM001_WorkOrderMultiController | 同上 | 上述四个同名DoAction + `GetMouldAssignItems`（分模表带出产出物）、`CollectDrawings`/`ViewDrawings`（图纸收集/查看）、`ChangeWorkShop`（换车间并重排工序状态）、`ChangeProcess`/`ProductionReworkProcess`（生成PPM050变更单） |
| PPM050_WorkOrderChangeController | Add/Update/Delete/Audit/UnAudit（恒失败）/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Close/UnClose/Import/Export/CommonQuery | `CalPlanDate`、`GetWipFishQty`（与PPM001系列同名同逻辑，各自独立实现一份） |

## 6 二开指南

- **扩展点**：`ParameterLoad`（PPM001_WorkOrder.Audit内嵌局部函数）统一读取`T_Sys_FormCfg`/`T_Sys_UserFormCfg`表单级配置，新增BOM展开相关参数应走这套配置表，不要在Business硬编码。
- **开发约束（铁律）**：
  1. 改PPM001_WorkOrder的字段/逻辑，必须同步检查PPM002_OutWorkOrder（共表）是否受影响——`fVdrID`判定分支散落在多处查询条件里，不是集中在一个位置。
  2. 新增/修改工单相关逻辑前，先确认目标业务场景用的是`PPM001_WorkOrder`还是`PPM001_WorkOrderMulti`——两套模型的Business类、Controller、DTO完全独立，改错一套不会报错但会导致另一套模型行为不一致。
  3. PPM050变更单的`UnAudit`是硬编码拒绝，不要尝试通过修改前端权限位来"允许反审核"——后端会无条件拒绝，需求变更应走"新开一张变更单"而不是"撤销旧变更单"。
  4. Post/UnPost/Enable/UnEnable在三个Business类里全部是未实现的空壳，如果业务需要真正的过账语义，需要从头设计，不能假设它们已经有基础实现可以复用。

## 7 技术风险

- **`PPM001_WorkOrder`和`PPM001_WorkOrderMulti`是两套完全独立的物理表**（`T_PPD_Work_Order` vs `T_PPD_Work_Order_Master`/`_Item`/`_Status`），概念上都叫"生产工单"，但没有任何外键或视图把两者关联起来。数据分析/报表如果只查了一张表，会漏掉另一套模型下的工单数据。
- **`ZURU_ERP.Base.BusinessModel/PPM/WorkOrderMulti/`目录下同时存在`PPM001_WorkOrderMulti*.cs`和`PPM_WorkOrderMulti*.cs`两套类映射同一张表**——修改表结构相关代码时必须同步排查两份声明是否都要改，否则会出现"改了一半"的字段不一致。
- **需求净额计算（`GetRequireQty`）依赖六类在途来源的实时查询汇总**（销售订单/工单/工单用料/MRP计划订单/采购申请/采购订单），任何一类表数据量增长后，这个方法的性能会随之下降，且六次独立查询没有包在同一个事务/缓存里，中间如有数据变动可能导致净需求计算结果与实际不完全一致。
- **成本维度记录的"停用而非删除"**（`T_Co_FP_WOrder_Dimensions.fEnable=false`）意味着这张表会持续增长，历史停用记录不会被清理，长期运行需要关注表规模。

## 8 跨模块影响点

- **委外模块（PUM/PPM002）**：改`PPM001_WorkOrder`表结构或`fVdrID`判定逻辑，直接影响委外工单PPM002的查询与业务分支（共表，见册A委外采购/本册1.1）。
- **库存模块（INV022非生产领料申请）**：`INV022_InvIssReq`携带`fWOrderID`/`fWOrderSeqNo`，配置`IsAutoGenPPReqInInvReq`打开时会拆分生成`PPM049_WOCnsmpReq`（工单消耗申请）——本册的工单是这条链路的下游归属对象，字段命名/主键变更需同步核对INV022侧的关联查询。
- **成本模块（FCM）**：PPM050变更单审核后生成/停用`T_Co_FP_WOrder_Dimensions`/`T_Co_FP_ProdOrder_Type`，是工单变更影响成本核算维度的具体落地点；工单本身的`fIsFinClosed`（财务结算标志）也是成本模块判断工单是否已完成结算的依据字段。
- **计划模块（MRP/MPS，PPM020系列）**：`fPlanOrderID`/`fPlanOrderNo`/`fMtoNo`/`fIsMrp`/`fIsMrpClosed`/`fIsMRPLockFlag`字段是工单与MRP计划订单之间的双向关联依据，本册未展开MRP运算引擎本身（留给未来的计划模块专册），但字段命名和用途已在此确认。
- 对应《全局精髓与模块关联册》条目：范式4（PPM050.UnAudit是范式5"后端硬拦截"的典型正例）、范式6（PPM001与PPM002共表）、范式11（PPM001回写销售/预测数量用全量重算覆盖）；**本册新增、尚未纳入册C正式目录的候选范式："同一业务概念存在两套完全独立的物理表并行实现"（PPM001_WorkOrder vs PPM001_WorkOrderMulti），建议后续更新册C时补入。**

## 附录 实体速查表

### PPM001_WorkOrder（节选，完整字段见1.1正文）

| 字段 | 中文注释 | 落库/计算 |
|------|----------|-----------|
| fWOrderID | 生产工单ID | 落库，PK |
| fWOrderNo | 生产工单号 | 落库 |
| fVdrID | 委外供应商 | 落库，共表判定字段 |
| fWoSrcType | 来源类型 | 落库 |
| fSalesOrderNo/fSalesSeqNo/fSalesOrderID | 销售订单号/序号/ID | 落库，需求穿透 |
| fSFOrderID/fSFOrderNo/fSFSeqNo | 销售预测单ID/号/序号 | 落库，需求穿透 |
| fPlanMode | 计划模式 | 落库 |
| fIsPlanConfirmed/fPlanConfirmerID/fPlanConfirmDate | 计划确认三件套 | 落库 |
| fIsConfirm/fConfirmerID/fConfirmDate/fStartDate/fIsStartFlag | 下达五件套 | 落库 |
| fIsSuspend/fSuspUserID/fSuspDate | 挂起三件套 | 落库 |
| fWipFishMaxQty/fWipFishMinQty/fWipCoverRate/fWipLessRate | 完工入库上下限及比例 | 落库 |
| fBomID | 配置BomID | 落库 |
| fIsMrp/fIsMrpClosed/fIsMRPLockFlag | MRP相关三标记 | 落库 |
| fProdCode/fProdName/fBomCode/fBukName/fDepartCode | 各类展示字段 | **IsIgnore不落库** |

### WorkOrderChange（节选）

| 字段 | 中文注释 | 落库/计算 |
|------|----------|-----------|
| fWOrderChgID | 生产工单变更ID | 落库，PK |
| fWOrderNo | 生产工单号 | 落库 |
| fChgType | 变更类型 | 落库，1/2 |
| fWorkShop/fWorkShopNew | 原/新生产车间 | 落库 |
| fWoSrcType/fWOrderTypeID/fTopWOrderNo/fIsTop/fDepartCode(New)/fDepartName(New)/fBaseLineCode/fLineName/fMouldAssNo/fRefCode | 各类展示/关联字段 | **IsIgnore不落库** |
