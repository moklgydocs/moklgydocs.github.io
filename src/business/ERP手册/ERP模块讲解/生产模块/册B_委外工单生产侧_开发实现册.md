# 委外工单生产侧 · 开发实现册

PPM002_OutWorkOrder ｜ PPM002_OutWorkOrderMulti

![生产模块功能菜单](../../ERP模块菜单图片/生产模块.png)

![生产模块业务流程图](../../流程图/生产模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《委外工单生产侧 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 委外工单主表（复用`T_PPD_Work_Order`）

`ZURU_ERP.Base.BusinessModel/PPM/OutWorkOrder/PPM002_OutWorkOrder.cs`，`[SugarTable("T_PPD_Work_Order", "ZURU_ERP")]`——与PPM001普通工单共表，本册只列委外场景下关键的落库字段，全字段以《生产工单》册附录为准，不重复搬运：

| 字段 | 落库/计算 | 含义 |
|------|-----------|------|
| fVdrID | 落库 | 委外供应商，唯一的委外判定字段 |
| fProcessFee | 落库，默认0 | 加工费用，MRP投放时初始化，非自动联动 |
| fProcessPrice | 落库，默认0 | 加工单价 |
| fIsPlanConfirmed/fPlanConfirmerID/fPlanConfirmDate | 落库 | 计划确认三件套，Audit方法体内直接写 |
| fIsConfirm/fConfirmerID/fConfirmDate | 落库 | 下达三件套 |
| fIsSuspend/fSuspUserID/fSuspDate | 落库 | 挂起三件套 |
| fPWOrderID/fPWOrderNo | 落库 | 上级工单指针，支持同表自关联的父子工单链 |
| fWoSrcType | 落库 | 来源类型，"50"=上级工单审核生成（`AddCurrentWorkOrder`里硬编码，L1271） |
| fProdCode/fProdName/fProdSpec/fBukName/fWoTypeName等 | **不落库（IsIgnore）** | 联表查询回填的展示字段 |

### 1.2 委外工单批量（复用普通工单批量的第二套物理表）

`PPM002_OutWorkOrderMulti.cs`→`[SugarTable("T_PPD_Work_Order_Master")]`，`PPM002_OutWorkOrderMulti_Item.cs`→`[SugarTable("T_PPD_Work_Order_Item")]`——这两张表名与《生产工单》册记录的`PPM001_WorkOrderMulti`所用表名**完全一致**，不是巧合，是两个模块的"批量视角"共用同一套物理表，靠记录里自带的委外/自制信息区分，不需要额外判定字段（这与主表层"共表靠fVdrID区分"是两种不同的复用方式，见第8章）。

## 2 生命周期与源码深读

### 2.1 Add——初始状态硬编码

`PPM002_OutWorkOrder.Business.cs` L62-74：

```
[CusAction(nameof(AddAop))]
Add(entity):
  entity.Mst.fStatus = "在录入"; fStatusCode = 0
  entity.Mst.fClose = "未结案"; fCloseCode = 0
  entity.Mst.fBaseQty = entity.Mst.fQty
  entity.Mst.fIsConfirm = false
  CalBaseWipFishQty(entity.Mst)     // 换算完工入库上下限的基本单位数量
  UpdatePlanQty(entity.Mst, "add")  // 更新计划数量占用
  return _businessBase.Add(entity)
```
【伪代码提炼，逐字源码见L62-74】——机械的初始状态赋值，无需逐行贴。

### 2.2 Audit——BOM展开三分流的完整实现（核心方法，L130-1499）

审核方法体量极大（约1370行），核心分流逻辑是内嵌的本地函数`SetWorkOrderEntity`（L594-650）：

```
SetWorkOrderEntity(bom_Item, path, qty, offset):
  children = bomList按fPRefUID/fPProdID匹配 bom_Item 的子项
  若 children 为空:
    若 bom_Item.fPurTypeCode ∈ {20自制,30外购,60配置}: 抛异常"BOM不存在"
    return
  for child in children:
    requireQty = GetRequireQty(child, qty, offset)   // 毛需求计算，可扣减现有库存/安全库存/预计入库
    if requireQty < 0: continue
    若 createSubWorkOrder=="1" 且 child.fPurTypeCode ∈ {20,30,60}:
      switch child.fPurTypeCode:
        case "30"外购:
          若 createOutWorkOrder=="0": AddPrOrderItem(child,...)   // 生成采购申请明细
          否则: AddCurrentWorkOrder(...)                          // 生成下级工单（同表自关联）
        case "60"配置 / "20"自制: AddCurrentWorkOrder(...)
    若 child.fBomType==6（模具）: continue（不往下展开）
    递归 SetWorkOrderEntity(child, path+",", requireQty, offset)
```
【伪代码提炼，逐字源码见L594-650，`GetRequireQty`完整实现见L652-818】——机械的BOM递归遍历压缩为伪代码，判定表达式（`fPurTypeCode`分支、`fBomType==6`跳过）保留原文语义。

关键判断逐字保留（L157-164，模具互斥硬拦截）：
```csharp
var isMouldOrder = _dal.Db.Queryable<T_Pub_CustBom>().With(SqlWith.NoLock).Any(o => o.fCBomID == workOrder.fBomID && o.fBomType == 6);
if (isMouldOrder)
{
    result.success = false;
    result.msg = _localizer["PPM001_MouldOrder_NotallowedAudit"];
    return result;
}
```

生成委外采购申请（L354-378，逐字保留，这是姊妹篇《委外采购》引用的同一段代码）：
```csharp
if (subPRDetails.Count > 0)
{
    var fBuyerIDs = subPRDetails.GroupBy(o => o.fBuyerID).Select(o => o.Key);
    AddPrOrderMaster();
    foreach (var item in fBuyerIDs)
    {
        subPurRequestDTO.Mst.fBuyerID = item == -1 ? null : item;
        ...
        result = await _businessPuRequest.Add(subPurRequestDTO);
        if (!result.success) { return result; }
    }
}
```
其中采购申请的业务类型来自（L468-472，`ParameterLoad`本地函数内）：
```csharp
var orderType = await _dal.Db.Queryable<PurOrderType>().With(SqlWith.NoLock).Where(o => o.fIsWw == true).Select(o => new { o.fPuTypID, o.fPuTypCode }).FirstAsync();
purOrderType = orderType.fPuTypID ?? 0;
purOrderTypeCode = orderType.fPuTypCode ?? "";
```
**注意**：这里生成的PUM007是给BOM里`fPurTypeCode=="30"`（外购）且`createOutWorkOrder=="0"`的子物料生成的采购申请，业务类型统一打上`fIsWw=true`那条委外类型——申请对象是BOM子物料，不是"委外加工费"这个概念本身。加工费字段（`fProcessFee`/`fProcessPrice`）在本方法全文range内**未被赋值或读取**（全文grep确认），佐证第1章"占位字段"的结论。

计划确认三件套的直接写（L406-413，"直接写死状态跳过标准流程"手法的又一次出现，但这次不是Audit()被跳过——本身就是Audit方法体，是"计划确认"这个子状态在Audit内部被直接置位，而不是走单独的确认动作）：
```csharp
if (workOrder.fIsPlanConfirmed == false)
{
    workOrder.fIsPlanConfirmed = true;
    workOrder.fPlanConfirmerID = App.User.fUserID;
    workOrder.fPlanConfirmDate = nowDate;
    _dal.Db.Updateable(workOrder).UpdateColumns(o => new { o.fIsPlanConfirmed, o.fPlanConfirmerID, o.fPlanConfirmDate }).WhereColumns(o => o.fWOrderID).ExecuteCommand();
}
```

### 2.3 UnAudit（L1507-1531）

```
UnAudit(entity):
  issueMaster = 查T_PPD_Work_Issue_Master(fWOrderID)
  若 issueMaster.fStatusCode==20 或 entity.fIsConfirm==true:
    拦截，msg=PPM001_Check_ConfirmOrAppro
  WorkIssueCommon.UpdateReplaceItem(...)   // 替代料状态改回"可选"
  物理删除 T_PPD_Work_Issue_Master/_Item（本工单）
  return _businessBase.UnAudit(entity)
```
【伪代码提炼，逐字源码见L1507-1531】——拦截条件本身逐字保留在上面的判断里，不做转译。

### 2.4 Close（L1633-1673）

```
Close(entity):
  workOrder = 查PPM002_OutWorkOrder(fWOrderID)
  若 fWipFishMinQty为0 且 fStockQty != fQty: 拦截 msg=PPM_QtyNoEqual
  若 fWipFishMinQty>0 且 fWipFishMinQty > fStockQty: 拦截 msg=PPM_Appro_CheckStockQty
  若 存在用料行 fTransLateQty < fMustQty: 拦截 msg=PPM013_Appro_ShouldOverMustQty
  若 存在用料行 fStockQty != fMustQty: 拦截 msg=PPM013_StockQtyNotEqualMustQty
  return _businessBase.Close(entity)
```
【伪代码提炼，逐字源码见L1633-1673】

### 2.5 Post/UnPost/Enable/UnEnable/Submit/UnSubmit——全部空壳

```csharp
public async Task<ApiResult> Post(PPM002_OutWorkOrderDTO entity)
{
    // 在这里添加你的代码...
    return await _businessBase.Post(entity);
}
```
六个方法体全部是这个模板（L1539-1625），逐字对照《生产工单》册PPM001的同类方法，代码风格一致——是脚手架生成后从未补充实现的样板，不是被删掉的功能。

### 2.6 委外工单批量的DoAction（PPM002_OutWorkOrderMultiBusiness.cs L1508-1536）

```
DoAction(action, o):
  switch action:
    "DoOperation": 计划确认/反确认/下达/反下达/挂起/反挂起（六种，同PPM002OperateEnum）
    "CommonUpdate": 配置更新
    "CalPlanDate": 计算计划完成日期
    "GetWipFishQty": 计算完工入库上下限
    "GetMouldAssignItems": 分模表带出产出物
    default: 空成功
```
【伪代码提炼，逐字源码见L1508-1536】——**没有"变更工艺"/"生产退工艺"这类主动生成PPM050变更单的分支**，与《生产工单》册记录的PPM001_WorkOrderMulti不同（后者确认存在该机制）。本册核实范围内，委外工单批量对变更单只有只读保护性查询（见下）。

变更单保护性拦截（L169-196，逐字保留判断逻辑）：
```csharp
var OrderChgs = await _businessBase.OperateServices.Db.Queryable<WorkOrderChange>().With(SqlWith.NoLock)
    .LeftJoin<WorkOrderChange_Item>((a, b) => a.fWOrderChgID == b.fWOrderChgID).With(SqlWith.NoLock)
                          .Where((a, b) => b.fWOrderID == entity.Mst.fWOrderID)
                          .Select((a, b) => new { a.fWOrderChgNo, b.fWOrderID, b.fWOrderSeqNo })
                          .ToListAsync();
foreach (var item in deleteOperate)
{
    var hasChange = OrderChgs.FirstOrDefault(x => x.fWOrderID == item.fWOrderID && x.fWOrderSeqNo == item.fWOrdSeqNo);
    if (hasChange != null)
    {
        deleteBuilder.AppendLine(_localizer["PPM001_Check_HasChgs", [item.fWOrdSeqNo.ToString(), hasChange.fWOrderChgNo]]);
    }
    ...
}
```
只在Update/Delete的校验阶段读取PPM050表做防呆，不写入PPM050。

## 3 转单机制

委外工单没有严格意义上的"转单过滤器"（TransOrder\目录不存在于本模块），下游关联是靠审核方法内联直调完成的：

| 上游动作 | 下游生成 | 实现方式 |
|----------|----------|----------|
| 委外工单Audit | 用料单（T_PPD_Work_Issue_Master/Item） | 进程内直调`_businessBaseIssue.Add(entityMst)`，本地组装Master/Item后传入 |
| 委外工单Audit（BOM外购子项，createOutWorkOrder=="0"） | 采购申请PUM007（fIsWw=true业务类型） | 进程内直调`_businessPuRequest.Add(subPurRequestDTO)` |
| 委外工单Audit（BOM自制/委外/配置子项，createSubWorkOrder=="1"） | 下级委外/生产工单（同表`T_PPD_Work_Order`） | 直接`Insertable`落库，非通过Add()方法 |

三条路径全部是**进程内直接调用/落库**，不是通过消息队列或异步任务，意味着任何一步失败（比如采购申请Add失败），整个Audit会中断并返回失败——但已经落库的下级工单（`Insertable`那部分）在方法当前实现里**先于**用料单/采购申请生成之前的判断路径不完全一致，二开改动这段逻辑时要留意执行顺序和失败回滚边界（本册核实范围内未见显式事务包裹这三步）。

## 4 审核联动全景

| 联动 | 触发条件 | 启停状态 |
|------|----------|----------|
| 生成用料单 | 每次Audit必然执行 | 活跃 |
| 生成委外类型采购申请 | BOM有外购子项且`createOutWorkOrder=="0"` | 活跃 |
| 生成下级工单 | `createSubWorkOrder=="1"`且本工单是顶层（`fPWOrderID`为空）且无已存在子工单 | 活跃（受系统参数门控） |
| 计划确认写入 | `fIsPlanConfirmed`为false时 | 活跃 |
| 委外/普通工单模具互斥拦截 | BOM的`fBomType==6` | 活跃硬拦截 |
| 变更单主动生成 | （在本册核实范围内）未发现 | 未确认，建议后续核实是否存在于其他触发点 |

## 5 Controller与DoAction端点表

`PPM002_OutWorkOrderController.cs`：标准CRUD（Add/Update/Delete/Audit/UnAudit/Close/UnClose）+ 专用端点：

| 端点 | 对应DoAction/方法 | 业务含义 |
|------|--------------------|----------|
| CalPlanDate | Business层`CalPlanDate` | 按提前期偏移计算计划完成日期 |
| DoOperation | Business层`DoOperation` | 计划确认/反确认/下达/反下达/挂起/反挂起六种操作的统一入口 |
| GetWipFishQty | Business层`GetWipFishQty` | 按超收/欠收比例换算完工入库数量上下限 |
| CommonUpdate | 基类`CommonUpdate` | 表单配置项更新（如`CreateOutWorkOrder`等系统参数） |

`PPM002_OutWorkOrderMultiController.cs`额外暴露`GetMouldAssignItems`（分模表带出产出物，供模具类委外场景使用）。

## 6 二开指南

**扩展点**：
- 加工费/加工单价字段目前完全依赖人工填写或变更单调整，如需自动从采购订单回填，需要在采购订单审核联动里补一条"回写委外工单fProcessFee/fProcessPrice"的联动，当前代码没有这条路径。
- 委外工单批量目前没有主动生成变更单的能力，如需支持批量变更委外供应商/数量，需要参照PPM001_WorkOrderMulti那份"变更工艺"DoAction的实现模式补齐。

**开发约束（铁律）**：
- 改动`T_PPD_Work_Order`任何通用字段的默认值/校验逻辑，必须同时验证对PPM001普通工单的影响，两者共表。
- 改动BOM展开递归逻辑（`SetWorkOrderEntity`/`SetDetailEntity`）要同时兼顾自制/委外/配置/虚拟件跳层四种子项类型，不能只测委外这一种。

## 7 技术风险

- Audit方法体内三条下游生成（用料单/采购申请/下级工单）没有发现显式事务包裹，中途失败的部分回滚依赖外层调用栈或数据库连接的隐式事务范围，需要结合实际部署环境的事务隔离级别确认。
- `GetRequireQty`内部对现有库存/安全库存/预计入库量的多轮查询（L682-816）是同步阻塞的多次数据库往返，BOM层级深、子项多时可能有性能瓶颈，本册未做压测验证，仅记录代码结构现状。

## 8 跨模块影响点

- **对姊妹篇《委外采购》册的补全**：那本讲了PUM007采购申请怎么被生成，本册补上了"生成的对象是BOM外购子物料，不是委外加工费本身"这个关键限定，两本合起来才不会让读者误以为"审核工单=锁定加工费"。
- **对《生产工单》册的呼应与差异**：委外工单和普通工单共享几乎全部机制（BOM展开、状态字段、Post空壳），差异只在`fVdrID`判定和加工费两个字段；委外工单批量与普通工单批量共享同一套Multi物理表，但普通工单批量有变更单生成能力，委外工单批量目前没有——这是一个具体的功能不对称点。
- **对本模块第五组《完工入库与报废》的预告**：委外工单的完工入库走与普通工单相同的PPM011流程，没有发现委外专属分支，具体机制留给那一组展开。
- **对全局精髓与模块关联册的候选条目**：普通工单批量与委外工单批量共用同一套第二物理表（`T_PPD_Work_Order_Master`/`_Item`），是"物理表按业务语义复用"范式在Multi层的又一次体现，但复用方式与主表层（靠判定字段区分）不同——是"同一张表天然同时承载两种业务，不需要额外判定字段"，值得作为该范式的一个变体补充进册C。

## 附录：实体速查表

**T_PPD_Work_Order（委外相关字段，全字段见《生产工单》册附录）**

| 字段 | 类型 | 中文注释 | 落库 |
|------|------|----------|------|
| fVdrID | int? | 委外供应商 | 是 |
| fProcessFee | decimal? | 加工费用 | 是 |
| fProcessPrice | decimal? | 加工单价 | 是 |
| fManTime/fMachTime | decimal? | 人工/机台实作工时 | 是 |
| fManReadyTime/fReadyTIme | decimal? | 人工/机台准备工时 | 是 |
| fMouldAssNo | string? | 分模表编号 | 是 |
| fCustID | decimal? | 委托客户ID | 是 |
| fBomCode/fProdDesc/fWorderTypeName等 | — | 展示用联表字段 | 否（IsIgnore） |

**T_PPD_Work_Order_Master/_Item（委外工单批量，字段与普通工单批量共用，详见《生产工单》册附录，本册不重复）**
