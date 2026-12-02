# 工单领料与消耗 · 开发实现册

PPM003_WOConsumption ｜ PPM013_WorkIssue ｜ PPM049_WOCnsmpReq

![生产模块功能菜单](../../ERP模块菜单图片/生产模块.png)

![生产模块业务流程图](../../流程图/生产模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《工单领料与消耗 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 PPM013用料单

| 表 | 实体类 | 说明 |
|----|--------|------|
| `T_PPD_Work_Issue_Item`（明细） | `PPM013_WorkIssue_Detail`（`ZURU_ERP.Base.BusinessModel/PPM/Work_Issue/`） | 落库实体，真身 |

关键字段（明细）：

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fWIssueID/fWIssueItemID | 用料单/用料单行主键 | 落库 |
| fWOrderID/fWOrderNo | 所属工单 | 落库 |
| fMustQty | 计划投料数量 | 落库，`[Required(ErrorMessage="计划投料数量不能为空")]` |
| fQty | 选单数量（WO来源累计已领） | 落库 |
| fPatchQty | 补料数量 | 落库 |
| fRetQty | 退料数量 | 落库 |
| fSelTransLateQty | 调拨选单数量（本册内实际是REQ来源校验时读取的"已领"对照字段） | 落库，`[Required(ErrorMessage="调拨选单数量不能为空")]` |
| fIssReqQty | 领料申请占用数量（REQ来源在**Post时**由原生SQL回写，与fQty/fSelTransLateQty是第三个独立记账字段） | 落库 |
| fCloseCode | 结案状态 | 落库，`[Required(ErrorMessage="结案状态代码不能为空")]` |

**用料单主表没有独立的.Model实体文件**——PPM013_WorkIssue.Business目录下能找到的只有DTO（`PPM013_WorkIssueDTO.cs`），主表实体`PPM013_WorkIssue`定义在`ZURU_ERP.Base.BusinessModel/PPM/WorkOrder/`目录（与PPM001工单共享的命名空间区域，未单独建`WorkIssue`子目录存放主表类，只有明细类单独放在`Work_Issue`子目录），是本组又一处实体分散存放、容易找错文件的例子。

### 1.2 PPM003消耗记录

| 表 | 实体类 | 说明 |
|----|--------|------|
| `T_InvD_DocMst_PP` | `PPM003_WOConsumptiona`（注意类名尾部多一个"a"，源码本身的命名，不是本册笔误） | 主表落库实体 |
| `T_InvD_DocItem_PP` | `PPM003_WOConsumptionItem` | 明细落库实体 |

主表/明细关键字段：

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fCntSourceType | 来源类型（WO/SUBWO/REQ/SUBPO） | 落库 |
| fTrType | 事务类型，固定"ISS-WOI" | 落库 |
| fIsAutoPost | 审核后是否自动过账 | 落库，`Audit()`读取后决定要不要联动调`Post` |
| fWIssueID/fWIssueItemSeq | 关联用料单/用料单行 | 落库 |
| fReqID/fReqNo/fReqstnrID/fReqstnrName | 关联消耗申请单及申请人（非REQ来源时会被`WorkOrderValidationStrategy.FinalBeforAddAsync`清空） | 落库 |
| fOthOrdItemID/fOthOrdItem | 委外来源关联字段（SUBWO/SUBPO专用） | 落库 |
| fTrScrQtq | 发料数量（采购单位） | 落库，`[Required(ErrorMessage="发料数量不能为空")]` |
| fTrQtq | 发料数量（基本单位） | 落库 |
| fIsBackFlush | 是否倒冲 | 落库，`[Required]`，本模块创建时恒为false |
| fRequireQty | 校验期间的剩余可领额度 | `[SugarColumn(IsIgnore=true)]`，不落库 |
| fCurrQty | 本次变更的增量 | `[SugarColumn(IsIgnore=true)]`，不落库 |

### 1.3 PPM049消耗申请

| 表 | 实体类 | 说明 |
|----|--------|------|
| `T_PPD_IssueReq_Master` | `PPM049_WOCnsmpReq` | 主表落库实体 |
| （对应明细表，随主表同源） | `PPM049_WOCnsmpReq_Detail` | 明细落库实体 |

关键字段：`fIssReqID`/`fIssReqNo`（主键与业务号）、`fStatusCode`（0录入/20审核）、`fCloseCode`（0未结/40已结，Post时由PPM003回写为已结）、`fDocNo`（关联消耗记录单号，转正后回填，防重复选用）、`fWOrderID`（关联工单，携带需求穿透关系）。明细`fQty`（申请数量，选单上限）、`fSelStockQty`/`fBaseSelStockQty`（已选库存数量，两种单位）。

## 2 生命周期与源码深读

### 2.1 PPM003：策略工厂——按来源分派校验逻辑

```csharp
// Business/PPM/PPM003_WOConsumption/PPM003_WOConsumption.Business/Common/ValidationStrategyFactory.cs L8-14
private readonly Dictionary<string, IValidationStrategy> _strategies = new Dictionary<string, IValidationStrategy>
{
    ["WO"] = new WorkIssueValidationDecorator(new WorkOrderValidationStrategy()),
    ["SUBWO"] = new WorkIssueValidationDecorator(new SubWorkOrderValidationStrategy()),
    ["REQ"] = new WorkIssueValidationDecorator(new RequisitionValidationStrategy()),
    ["SUBPO"] = new PurchaseOrderValidationStrategy()
};
```

业务翻译：四种来源里，`WO`/`SUBWO`/`REQ`三种都被`WorkIssueValidationDecorator`包了一层，`SUBPO`没有。装饰器补的是所有来源共通的"用料单存在性/挂起校验"（见2.3），`SUBPO`（对委外采购订单发料）不涉及用料单，所以不需要这层装饰。

### 2.2 PPM003：责任链——五步走的新增/修改校验流程

【伪代码提炼，逐字源码见`Application/AddProcess.cs`L18-31】

```
AddProcess.CreateValidationChainAsync()
  strategyFactory = new ValidationStrategyFactory()
  chain = MstValidationHandle()
    .SetNext(MaterialRelationHandle())
    .SetNext(SetDefaultValueHandle())
    .SetNext(SourceTypeValidationHandler(strategyFactory))
    .SetNext(StockRelationHandle())
    .SetNext(SourceTypeBeforAddHandler(strategyFactory))
  返回 chain
```

`ValidationHandler`抽象类（`Common/ValidationHandler.cs`L3-12）是这条链的骨架，`SetNext`返回下一个节点自身（不是`this`），这是链式Builder写法的标准手法。`UpdateProcess.cs`组装的链条结构与`AddProcess`相同（同样五步），`AutoAddProcess.cs`是PPM049开关打开时自动生成消耗记录走的处理器，链路结构也一致，差异只在`ValidationContext`的初始化参数（带`FromVoucherId`）。

`SourceTypeValidationHandler`（`Validation/SourceTypeValidationHandler.cs`L9-18）和`SourceTypeBeforAddHandler`（同目录，L9-18）内部都只做一件事：取出`ValidationStrategyFactory.GetStrategy(master.fCntSourceType)`，分别调用策略的`ValidateAsync`（校验剩余可领量，见2.4/2.5）和`FinalBeforAddAsync`（收尾清理，见2.4）。责任链本身不关心来源差异，差异全部下沉到策略里。

### 2.3 WorkIssueValidationDecorator：所有非委外-采购来源共通的用料单校验（真实源码）

```csharp
// Strategy/WorkIssueValidationDecorator.cs ValidWorkIssueRelation方法
if (workissue.fStatusCode == 0) { /* locator["unApprove", ...] 用料单未审核 */ }
if (workissue.fStatusCode == 40) { /* PPM003_CaseClosure 用料单已结案 */ }
if (workissue.fIsSuspend ?? false) {
    context.ErrorMessages.Add(locator["PPM003_WorkOrder_Hangup", [workissue.fWOrderNo, workissue.fWOrderSeqNo.ToString()]]);
}
// 来源类型与工单/用料单属性不匹配时拦截：
var fWoex = context.DTO.Mst.fCntSourceType == "WO" && (workissue.fWOrderTypeID == 3 || workissue.fWOrderTypeID == 4);
var fWoSeq = context.DTO.Mst.fCntSourceType == "WO" && workissue.fIsIssReq == true;
var fSubWoEx = context.DTO.Mst.fCntSourceType == "SUBWO" && workissue.fWOrderTypeID != 3;
if (fWoex || fWoSeq || fSubWoEx) { /* PPM003_Issue_fWOrderTypeEx */ }
```

业务翻译：装饰器在调用内层策略之前，先统一校验用料单本身是否已审核、是否已结案、**所属工单是否被挂起**（`fIsSuspend`——与《生产工单》册确认的工单三布尔字段之一是同一个字段，挂起状态由工单侧维护，本册在领料环节读取生效）、来源类型是否与工单类型/`fIsIssReq`标记匹配（比如`WO`来源不能对`fWOrderTypeID`是3/4的工单直接领、`SUBWO`来源必须对应`fWOrderTypeID=3`的子工单）。这条校验对`WO`/`SUBWO`/`REQ`三种来源统一生效（`SUBPO`不经过这层装饰器）。错误消息资源键`PPM003_WorkOrder_Hangup`被PPM003/PPM005_WOConsumptionRet/PPM011_WOGoodsReceipt三个模块共用（全仓库grep确认），不是PPM003独有的文案。

装饰器的`AfterAddAsync`/`AfterUpdateAsync`还会额外维护`PPM_WorkOrderMulti_Item`（注意类名没有"001"前缀，是《生产工单》册记录过的"同表多份声明"疑点类之一）上的`fIsStockFlag`（是否已领料标记）——领了料就置true，`AfterUpdateAsync`里还会判断"用料单选单数量和调拨选单数量是否都归零"来决定要不要把标记退回false（L~90-115一带，判断条件`item.fSelTransLateQty==0 && item.fQty==0`）。这是PPM001_WorkOrderMulti体系（生命周期状态机字段之一）会被本组单据直接回写的又一个跨模块耦合点。

### 2.4 WorkOrderValidationStrategy：直接对工单领料的额度校验

```csharp
// Strategy/WorkOrderValidationStrategy.cs L93-120
item.fRequireQty = woIssueItem.fMustQty + (woIssueItem.fPatchQty ?? 0);
var noSendQry = item.fRequireQty - woIssueItem.fQty + woIssueItem.fRetQty;
...
if (noSendQry <= 0) { /* PPM003_WIssue_NoQty */ }
var fRequireQty = GetfRequireQty(...); // 本次批量操作里对同一用料单行的累计申请量
if (noSendQry < fRequireQty) { /* PPM003_WIssue_OverNoSend */ }
```

业务翻译：剩余可领 = (计划量+补料量) − 已领量(`fQty`) + 退料量。如果剩余可领≤0直接拒绝（"没有可领的量了"），如果本次要领的量超过剩余可领也拒绝（"超发"）。校验通过后，`ValidateAsync`末尾（L149-153）把本次变更量累加进`workIssue_Details`（用料单明细）的`fQty`/`fBaseQty`——**这一步在Add/Update阶段的内存对象上就完成了，随后由`OperateBusiness.Post`（不是Audit）里的`Db.Updateable(entity.workIssue_Details).ExecuteCommand()`落库**（PPM003_WOConsumptionBusiness.cs L455/L509一带）。

### 2.5 RequisitionValidationStrategy：对消耗申请单选单的额度校验，与工单路径不对称

```csharp
// Strategy/RequisitionValidationStrategy.cs L141-163
item.fRequireQty = woIssueItem.fMustQty + (woIssueItem.fPatchQty ?? 0);
var noSendQry = item.fRequireQty - woIssueItem.fSelTransLateQty + woIssueItem.fRetQty;   // 注意：这里用fSelTransLateQty，不是fQty
...
if (woCnsmpReqsItem.fQty < fRequireQty1) { /* MaterialRequisitionRequest_Line_ExceedsQty */ }
```

业务翻译：`REQ`来源计算"剩余可领"时，对照的是用料单的`fSelTransLateQty`，不是`WorkOrderValidationStrategy`用的`fQty`——两条路径的"已领"记账字段不是同一个。更关键的是，`RequisitionValidationStrategy.ValidateAsync`（L166-218）里原本对应"更新用料单`fCurrQty`累计"的那一段代码整段被注释（L169-173/183-187/199-203三处`if (woIssueItem != null){...}`块），只保留了更新消耗申请单自己`fSelStockQty`的部分（L175-179/189-193/205-209）。也就是说**在Add/Update阶段，REQ来源不会像WO来源那样把变化量同步进用料单的内存对象**。

真正让`REQ`来源反映到用料单上的，是`Post`阶段的一段原生SQL（`PPM003_WOConsumptionBusiness.cs`Post方法内，约L470-476）：

```sql
-- 【源码原文，逐字保留】
update a
    set a.fIssReqQty = a.fIssReqQty - b.fQty + b.fStockQty,
    fBaseIssReqQty = a.fBaseIssReqQty - b.fBaseQty + b.fBaseStockQty
from T_PPD_Work_Issue_Item a
inner join T_PPD_IssueReq_Item b ON a.fWIssueItemID = b.fWIssueItemID
where b.fIssReqID = @fIssReqID
```

业务翻译：这条SQL更新的是用料单明细的**第三个**"已领"字段`fIssReqQty`（不是`fQty`，也不是`fSelTransLateQty`），取值来自消耗申请明细表`T_PPD_IssueReq_Item`的`fQty`/`fStockQty`差值。**同一张用料单明细行，"已经领了多少"这件事被三个不同字段分别记录，取决于来源类型和执行阶段（Add时更新内存对象 vs Post时跑原生SQL）**——这是本组最值得二开前认真核对的一处技术债，直接影响任何"用料单还剩多少没领"的查询是否准确。

### 2.6 死代码确认：CheckAop与NewCheckAop——两代验证机制的孤儿

```csharp
// PPM003_WOConsumptionBusiness.cs L124/L176
//[CusAction(nameof(NewCheckAop))]//新增前后的切面
public async Task<ApiResult> Add(PPM003_WOConsumptionDTO entity)
...
//[CusAction(nameof(NewCheckAop))]//修改前后的切面
public async Task<ApiResult> Update(PPM003_WOConsumptionDTO entity)
```

全仓库grep确认`CheckAop`（`Actions/CheckAop.cs`，1100+行，早期版本的完整校验逻辑）和`NewCheckAop`（`Actions/NewCheckAop.cs`，精简版）都**没有任何`[CusAction]`挂载点**——不是"新旧交替中"，是两代都已经死了，当前生效的是Application层的责任链（2.2）。这是"AOP特性被注释但类文件完好"死代码形态的又一例，特殊之处是**同一个模块里连续两代验证机制都成了孤儿**，说明团队至少重构过两轮：`CheckAop`→`NewCheckAop`→责任链+策略模式。

### 2.7 会计期间校验：AuditAop与PostAop里都被注释掉了

```csharp
// Actions/AuditAop.cs 与 Actions/PostAop.cs 开头均有此段（位置一致）
//会计期间校验
//PeriodCommon periodCommon = new PeriodCommon();
//apiResult = await periodCommon.PPMPeriodDateCheck(model.fDocMstID, mst);
//if (!apiResult.success)
//{
//    context.BeforeResult = apiResult;
//    return;
//}
```

业务翻译：审核和过账两个切面本来都要先校验记账日期是否落在已关闭的会计期间内，但这段校验代码在两个切面文件里都被注释掉了——**当前系统里，PPM003消耗记录的审核/过账不受期间关闭状态约束**。这是一个真实存在、影响面直接关联期间控制这条通用机制的技术风险，详见7.1。

## 3 转单机制

本组不存在采购/销售链意义上的"上下游过滤器SQL"（PPM003不是从上游单据成批转单生成的），三张单据之间的"转单"体现为字段级关联和选单查询：

- **PPM049→PPM003**（选单路径）：`GetREQList`（`PPM003_WOConsumptionBusiness.cs`L709-762）查询条件`fStatusCode=20 AND fCloseCode=0 AND fDocNo为空`，选中后走`AddProcess`生成消耗记录，`RequisitionValidationStrategy.AfterAddAsync`（L20-31）回填`PPM049_WOCnsmpReq.fDocNo`。
- **PPM049→PPM003**（自动生成路径）：`PPM049_WOCnsmpReqBusiness.Audit`（L313-330）在系统参数`IsReqAutoGenInvDoc`为真时，直接`ModuleLoader.LoadBusinessModule("PPM003_WOConsumption", "GenerateVoucher", ...)`进程内调用，跑`AutoAddProcess`责任链。
- **PPM001（工单Audit）→PPM013**：工单审核时按BOM展开生成用料单明细（`PPM001_WorkOrderBusiness.Audit`内嵌逻辑，构造`PPM013_WorkIssueDTO`后调用`_businessBaseIssue.Add`），不是PPM013自己发起的Add。
- **PPM050（工单变更）→PPM013**：变更单审核下发后，写入`T_PPD_Work_Order_ChgIssue_Log`，PPM013的`GenerateIssue`这个DoAction（`GenerateIssueAsync`，L744起）读取该日志表按`fChgIssueLogID`重新生成/调整用料单行——这是《生产工单》册记录的PPM050"下发"机制在用料单侧的落地点，本册接住这条线，不重复展开PPM050自身的审核逻辑。

## 4 审核联动全景

| 单据 | 审核后联动 | 启停状态 |
|------|-----------|----------|
| PPM003 Audit | 若`fIsAutoPost=true`，联动调用自身`Post`（`ModuleLoader.LoadBusinessModule("PPM003_WOConsumption","Post",...)`，L343-345） | 活跃 |
| PPM003 Audit（会计期间校验） | `AuditAop.Before`里的`PPMPeriodDateCheck`调用被注释 | **停用** |
| PPM003 Post | 回写用料单`workIssue_Details`/委外单`outsourcingOrders`；若REQ来源，结案PPM049并跑原生SQL回写`fIssReqQty`；调`StockCommon.UpdateStock`生成库存交易 | 活跃 |
| PPM003 Post（会计期间校验） | `PostAop.Before`同样注释 | **停用** |
| PPM049 Audit | 若`IsReqAutoGenInvDoc=true`，联动生成PPM003消耗记录 | 活跃（受配置开关控制） |
| PPM049 UnAudit | 先`CheckDown`校验下游（错误资源键`IssueRequestHasDownstreamCannotUnAudit2`），阻止已被消耗记录引用的申请单被反审核 | 活跃 |
| PPM013（工单Audit联动生成） | 由PPM001/PPM002的Audit方法内嵌调用生成，PPM013自身不发起 | 活跃 |
| PPM013 GenerateIssue | 由PPM050变更下发日志驱动，重新生成/调整用料单行 | 活跃 |

## 5 Controller与DoAction端点表

| 单据 | 标准端点 | 自定义DoAction | 业务含义 |
|------|----------|----------------|----------|
| PPM003 | Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Import/Export/CommonQuery | `GetDataSourceByBatch`/`GetDataSourceBySerial`（批次/序列号选源数据）、`Picking`（走`PickingCommon`拣货分配）、`GetREQList`（查可选用的消耗申请单）、`GenerateVoucher`（非DoAction，是PPM049自动生成路径直调的公开方法） | 领料执行的全部动作 |
| PPM013 | Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Close/UnClose/Import/Export/CommonQuery | `SetLockFlag`（锁定/解锁用料单行库存额度）、`CalIssueDetailQty`（重算明细数量）、`GenerateIssue`（由PPM050变更日志驱动重新生成用料单行） | 用料单的完整生命周期与变更下发承接点 |
| PPM049 | Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Close/UnClose/Import/Export/CommonQuery | `GetDetails`/`GetWorkOrderDetails`（按工单/明细反查申请数据） | 消耗申请的完整生命周期 |

## 6 二开指南

**扩展点**：
- 新增第五种领料来源类型时，只需要在`ValidationStrategyFactory._strategies`字典里加一项、新写一个实现`IValidationStrategy`的策略类，不需要改动责任链结构（`AddProcess`/`UpdateProcess`）本身——这是策略模式带来的正面扩展性。
- `IsReqAutoGenInvDoc`这个开关如果要在生产链再复用（比如给第三种"消耗申请"场景），务必先确认PPM049/INV022/INV025三个模块各自读取该配置的方式（字符串值判断 vs 配置行是否存在），不能假设行为一致。

**开发约束（铁律）**：
- 不要在`WorkOrderValidationStrategy`/`RequisitionValidationStrategy`之外的地方直接改`T_PPD_Work_Issue_Item`的`fQty`/`fSelTransLateQty`/`fIssReqQty`三个字段，三者的写入时机和触发条件互不相同，绕过策略类直接改字段极易造成账实不一致。
- `CheckAop.cs`/`NewCheckAop.cs`已确认是死代码，二开时不要因为"看到一个校验类就顺手改它"而浪费时间——改动生效路径永远是`Application`目录下的Process类和`Strategy`/`Validation`目录。
- 如果要恢复会计期间校验，`AuditAop.Before`和`PostAop.Before`两处都要恢复，只改一处会导致"审核卡期间、过账不卡"或反过来的不一致状态。

## 7 技术风险

1. **会计期间校验完全停用**：PPM003的Audit和Post两个切面里，`PeriodCommon.PPMPeriodDateCheck`调用均被注释，当前系统对已关闭会计期间的领料记账没有任何拦截。对照通用机制"期间控制"（`T_Sys_Period_Status`按模块开关，业务模块先结总账后结）——生产模块的这一环实际上是缺口状态，一旦跨期误操作，账面月份和实际领料月份可能不一致。
2. **三字段并存的账实一致性风险**：`fQty`/`fSelTransLateQty`/`fIssReqQty`分别在不同路径、不同阶段写入用料单明细，一旦某条路径的写入失败或被跳过（比如批量导入绕过了正常的Add/Post流程），三个字段会互相打不上账，且没有任何一处代码做过三者的交叉校验。
3. **`GetREQList`选单窗口的竞态风险**：判断"申请单是否已被选用"仅靠`fDocNo`是否为空这一个字段，两个仓管几乎同时选中同一张申请单时，没有行锁/唯一性约束保证不会被重复转正。
4. **`ModuleLoader.LoadBusinessModule`进程内跨模块调用**：PPM049触发PPM003、PPM003触发自身Post，都是通过这个反射式的模块加载器完成，不经过标准Controller/DoAction路径，调用栈里出现异常时的错误定位比走正常端点更麻烦，排障时要留意。

## 8 跨模块影响点

- **对库存链的影响**：PPM003过账生成的库存交易（`T_InvD_TrHistMst/Item`，`fTrType="ISS-WOI"`）直接减少仓库库存，与库存链《其他收发与报废》册讲过的`T_InvD_DocMst_Inv`共享物理表范式是同一套设计惯例的生产模块变体（`T_InvD_DocMst_PP`），二开时判断"这张表是干什么的"同样要先看`fTrType`，不能只看表名。
- **对库存链《领料退料申请》册的呼应**：PPM049与INV022/INV025共用配置键`IsReqAutoGenInvDoc`（第三次出现），但PPM049的检查方式（`SysConfigCommon().GetCheckValue`布尔值）与INV022（字符串值判断）、INV025（行是否存在）又不相同——三个模块用同一个键名，三种不同的读取方式，二开时改这个配置的语义前必须逐一确认三处消费代码。
- **对《生产工单》册（PPM050）的呼应**：PPM050变更单下发后写入`T_PPD_Work_Order_ChgIssue_Log`，PPM013的`GenerateIssue`DoAction读取该日志重新生成用料单行——工单变更最终要靠用料单侧这个动作才能让"应领数量"跟着调整过来，不会自动同步。
- **对《完工入库与报废》册（待重写）的预告**：`fIsBackFlush`字段的真正触发点在PPM011完工入库，本册只确认了"PPM003不做倒冲"这个边界，具体倒冲算法留给该册展开。

## 附录 实体速查表

### PPM013_WorkIssue_Detail（`T_PPD_Work_Issue_Item`，用料单明细）

| 字段 | 中文注释 | 落库/IsIgnore |
|------|----------|---------------|
| fWIssueItemID | 用料单行主键 | 落库 |
| fWIssueID/fWOrderID/fWOrderNo | 所属用料单/工单 | 落库 |
| fMustQty | 计划投料数量 | 落库 |
| fQty | 选单数量 | 落库 |
| fPatchQty | 补料数量 | 落库 |
| fRetQty | 退料数量 | 落库 |
| fSelTransLateQty | 调拨选单数量 | 落库 |
| fIssReqQty/fBaseIssReqQty | 领料申请占用数量（两种单位） | 落库 |
| fCloseCode | 结案状态代码 | 落库 |

### PPM003_WOConsumptionItem（`T_InvD_DocItem_PP`，消耗记录明细）

| 字段 | 中文注释 | 落库/IsIgnore |
|------|----------|---------------|
| fDocItemID/fDocMstID | 出入库单行/主表ID | 落库 |
| fWIssueID/fWIssueItemSeq | 关联用料单/行号 | 落库 |
| fPoBillCode/fPoOrderSeq/fPoItemID/fPoBillID | 采购订单相关（SUBPO来源） | 落库 |
| fOthOrdItem | 委外明细行（SUBWO来源） | 落库 |
| fTrScrQtq | 发料数量（采购单位），`[Required]` | 落库 |
| fTrQtq | 发料数量（基本单位） | 落库 |
| fTrType | 事务类型，固定"ISS-WOI" | 落库 |
| fIsBackFlush | 是否倒冲，`[Required]` | 落库 |
| fIssReqNo/fIssReqSeqNo | 领料单号/行（展示用） | IsIgnore |
| fRequireQty | 校验期间剩余可领额度 | IsIgnore |
| fCurrQty | 本次变更增量 | IsIgnore |

### PPM049_WOCnsmpReq（`T_PPD_IssueReq_Master`，消耗申请主表）

| 字段 | 中文注释 | 落库/IsIgnore |
|------|----------|---------------|
| fIssReqID/fIssReqNo | 主键/业务编号 | 落库 |
| fStatusCode/fCloseCode | 审核状态/结案状态 | 落库 |
| fDocNo | 关联消耗记录单号 | 落库 |
| fWOrderID/fWorkshop/fPlantID | 关联工单/车间/工厂 | 落库 |
| fReqstnrID/fReqstnrName | 申请人 | 落库 |
