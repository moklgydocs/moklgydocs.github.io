# 标准成本引擎与结算钩稽 · 开发实现册

StdCost_Core（ZURU_StdCost） ｜ FCM095_HSPurSettled ｜ FCM096_OneKeyAutoCOHS

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《标准成本引擎与结算钩稽 · 业务与设计册》与《全局精髓与模块关联册》。

> **成本链v4.0重写至此收尾。**

## 1 数据实体与表结构

### 1.1 FCM095_HSPurSettled（真实落库实体）

表：`T_Co_HSPur_Hook_Master`

| 字段 | 类型 | 含义 | 落库/IsIgnore |
|------|------|------|---------------|
| fPurHookID | long | 主键，自增 | 落库 |
| fPurHookCode | string | 结算单号 | 落库 |
| fHookDate | DateTime | 结算日期 | 落库 |
| fYear/fPeriod | int | 结算年/期间 | 落库 |
| fYearPeriod | int | 年期组合 | 落库 |
| fBukrs | int | 公司代码 | 落库 |
| fBukName | string | 公司名称 | **IsIgnore**，查询时联表带出 |
| fCreatorID/fCreator/fCDate/fModifierID/fModifier/fModiDate | — | 标准审计字段 | 落库 |

（`HSPurSettledItem.cs`/`HSPurSettledItemExp.cs`为明细表，本册未展开逐字段，业务上是钩稽记录的行级明细。）

### 1.2 FCM096_OneKeyAutoCOHS（触发器单据，弱持久化）

`FCM096_OneKeyAutoCOHSDTO.Mst`的关键字段是运行参数而非业务实体字段：`fCalcDimID`（核算维度）、`fSteps`（指定步骤数组）、`IsResetCalc`、`fIsExcludePeriodClose`、`fHSCalcID`。真正的运行状态落在两张独立表：`T_Co_AutoAC_Master`（批次主表，含`fRunBatchID`/`fRunBatchNo`/`fRunStatus`/`fYear`/`fPeriod`/`fBukrs`/`fAcctPolicyID`/`fAcctSystemID`）与`T_Co_AutoAC_Status`（按批次+步骤记录`fStep`/`fStepStatus`/`fStartDate`/`fEndDate`）。

### 1.3 StdCost_Core内存实体（非落库，纯计算用DTO）

`StdCost_Entity\`下的`ProdMst`/`BOMMst`/`BOMItem`/`RMCostItem`/`ManuCostItem`/`MngCostItem`/`UnitMst`/`SysPara`/`CalcPara`/`CheckDataLog`全部是运算专用的内存对象，构造方式是从数据库/存储过程读出后转换而来（`DbObjConvert.cs`），本身不带`[SugarTable]`落库特性，运算结束即释放（`Calculator.cs`第186-192行`prjSolution = null; mObjectData = null; GC.Collect();`显式清理）。

## 2 生命周期与源码深读

### 2.1 StdCost_Core.Calculator.CalcStdCost——运算总入口

```
CalcStdCost(_StdCostArgs, out mrpErr)          【源码见Calculator.cs L116-211，逐字保留】
  1. InitData(_StdCostArgs, out mrpErr)         → 失败则整体返回false
  2. CalcStdCost(out prjSolution, out mrpErr)   → 核心计算（Calculator.Calc.cs，本册未逐行摘录，属机械分摊逻辑）
  3. SaveData(prjSolution, out mrpErr)          → 写回结果
  4. 清空引用+GC.Collect()
```

【伪代码提炼，逐字源码见Calculator.cs L223-325】
```
InitData(_StdCostArgs)
  ReadData(_StdCostArgs) → 失败则返回false
  CheckValidate_AfterReadData() → 检查是否读到物料数据，失败则返回false
  LinkObjData() → 挂接BOM/物料/成本要素字典索引，失败则返回false
  CheckValidate_AfterLinkObjData() → 检查自制件是否都有BOM，失败则返回false
  返回true
```

`LinkObjData`（L335-561）核心校验摘录（逐字，L641-663）：
```csharp
mObjectData.lstProdMst.ForEach(x =>
{
    if (x.fPurTypeCode == "20" || x.fPurTypeCode == "30" ||
        x.fPurTypeCode == "40" || x.fPurTypeCode == "50" ||
        x.fPurTypeCode == "60" || x.fPurTypeCode == "70")
    {
        if (!mObjectDictData.dictBOMMst_ProdKey.ContainsKey(x.ProdKey))
        {
            sTmp += x.fProdCode + "," + x.fRefUID + "\r\n";
        }
    }
});
if (sTmp != "") { sMsg += "以下[物料]未读取到BOM\r\n" + sTmp; }
```
业务翻译：`fPurTypeCode`在`20/30/40/50/60/70`这几个值范围内的物料被系统认定为"自制类"，自制类物料如果连不到BOM主表就直接判定为数据错误，不允许继续计算——避免"这个产品没配方却硬要算出成本"的荒谬结果。

### 2.2 FCM096.DoFCMEventAsync——一键核算触发方法（逐字关键片段）

前置校验三连（L246-285，逐字）：
```csharp
if (entity.Mst?.fCalcDimID == null) { ... msg = "核算维度不能为空,请检查!"; }
var isFPEndInitial = ... Where(t => t.fFinTypeCode == "FP" && t.fKey == "IsEndInitial" ...).FirstAsync();
if (isFPEndInitial == null || isFPEndInitial.fValue != "1") { ... msg = $"核算体系:{...}未结束产品初始化,请检查!"; }
var hasHSRange = ... Where(t => t.fStatusCode == 20 && t.fEnable == true ...).AnyAsync();
if (!hasHSRange) { ... msg = $"...核算范围是否已审核或已启用,请检查!"; }
var acMasterentity = ... OrderByDescending(r => r.fRunBatchID).FirstAsync();
if (acMasterentity != null && acMasterentity.fRunStatus == "1")
{
    ... msg = $"已有一笔正在计算中，不能重复运行。请管理员检查表【T_Co_AutoAC_Master】fCalcDimID:{...} fRunBatchNo:{...}";
}
```
业务翻译：四道闸门依次拦截——核算维度必填、产品初始化必须已结束、核算范围必须已审核启用、不能有正在跑的批次。第四道闸门就是并发保护的落地代码，直接查`T_Co_AutoAC_Master`最新一条记录的`fRunStatus`，等于"1"（进行中）就拒绝。

触发分派（L292-328，逐字关键行）：
```csharp
apiResult = await NewStartAsync(entity);
T_Co_AutoAC_Master mst = apiResult.response as T_Co_AutoAC_Master ?? new();
var fcmEvent = new CoordinatorParam() { ... fSteps = entity.Mst.fSteps, fRunBatchID = mst.fRunBatchID, ... };
if (entity.Mst.fSteps == null || entity.Mst.fSteps.Any() == false)
{
    _coordinator.Run(fcmEvent);
}
else
{
    _coordinator.RunNodes(fcmEvent);
}
```
业务翻译：不指定步骤就跑全流程（`Run`），指定了步骤就只跑那几个节点（`RunNodes`）——同一个`ITaskCoordinator`接口两种调用方式对应"全量"和"局部重算"两种场景。

### 2.3 NewStartAsync——批次生成与状态初始化

```csharp
List<SugarParameter> paramList = [
    new SugarParameter("@fCalcDimID", fCalcDimID),
    new SugarParameter("@UserCode", fUserCode),
    ...
    new SugarParameter("@fRunBatchNo", "", true),
    new SugarParameter("@RtnTblResult", "1"),
];
using var ds = await _businessBase.OperateServices.Db.Ado.UseStoredProcedure()
    .GetDataSetAllAsync("SP_CoHS_GetRunBatchNo", paramList);
```
【知识边界】`SP_CoHS_GetRunBatchNo`存储过程内部如何生成批次号、如何写`T_Co_HSOut_Calc`等表，SQL在C#代码里不可见，本册不越权猜测其内部实现，只记录调用方式与输出字段（`fHSCalcID`/`fRunBatchNo`/`fYear`/`fPeriod`/`fBukrs`/`fAcctPolicyID`/`fAcctSystemID`）。

10步状态初始化用Redis `HashEntry`数组双写（L410-441，逐字摘录见册A 2.5，此处不重复），区分"完整10步"与"跳过关账的9步"两种初始化模板（`fIsExcludePeriodClose`分支）。

### 2.4 FCM095_HSPurSettledBusiness——纯CRUD空壳（伪代码提炼）

【伪代码提炼，逐字源码见FCM095_HSPurSettledBusiness.cs全文18个方法】
```
Add/Update/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/
Import/Export/Post/UnPost/Close/UnClose/CommonQuery
  全部 → 直通 _businessBase.对应方法(entity)，零自定义逻辑

Delete（唯一有挂载的方法）
  [CusAction(nameof(DeleteAop))] → 走DeleteAop切面 → _businessBase.Delete(entity)
```
业务翻译：这个类本质上是SqlSugar CRUD框架的一层薄壁纸，唯一的定制点是删除前的切面校验（`DeleteAop.cs`，本册未展开其内部逐行逻辑，因为它就是标准的"删除前检查引用"套路，不含特殊业务规则）。

## 3 转单机制

本组三者之间没有传统意义的"转单过滤器"（TransOrder），因为：
- StdCost_Core是纯计算引擎，输入输出都是内存对象+存储过程，不是单据转单。
- FCM096触发的是内部计算流水线（`ITaskCoordinator`节点分派），不是单据到单据的转单。
- FCM095是日志表，没有上下游转单关系。

## 4 审核联动全景

| 单据/组件 | 审核联动 | 启停状态 |
|-----------|----------|----------|
| FCM095 | 无自定义联动，Audit/UnAudit为空壳直通 | 活跃（但无实际业务效果） |
| FCM096 | `DoFCMEventAsync`不走标准Audit流程，是自定义DoAction | 活跃，唯一触发入口（本册核实结论） |
| StdCost_Core | 无审核概念，纯批处理函数调用 | 活跃 |

## 5 Controller与DoAction端点表

| 端点 | 所属 | 业务含义 |
|------|------|----------|
| `DoAction("DoFCMEvent")` | FCM096Controller | 触发一键核算，唯一入口 |
| `DoAction("GetRunStatus")` | FCM096Controller | 轮询当前批次10步执行状态 |
| `ExecReCalc` | FCM096Business（非DoAction，普通方法） | 局部重算指定步骤 |
| `Remind` | FCM096Business | 计算前提醒：期间未关账/已有凭证风险 |
| `GetZeroCostPriceRuleConfig`/`UpdateZeroCostPriceRuleConfig` | FCM096Business | 零成本取价规则的查询/排序修改 |
| `CommonQuery` | FCM095Controller | FCM095日志表的通用查询，无自定义端点 |

FCM002工作台调用`StdCost_Core.Calculator.CalcStdCost`的方式是**直接实例化调用**，不经过DoAction路由（`FCM002_StdCostCommon.cs`内直接`new Calculator()`并调用方法），这与MRP工作台调用`MRP_Core.Calculator`的方式一致。

## 6 二开指南

**扩展点**：
- 零成本取价规则（`T_Co_HS_ZeroCost_PriceRule`）支持按`fCalcDimID`维度配置不同优先级，新增取价来源类型只需扩表+改前端下拉，不需要改`GetZeroCostPriceRuleConfig`的查询逻辑。
- `fSteps`局部重算机制天然支持"只重跑某几步"，二开如果要新增第11个步骤，需要同时改`StepList`字典、Redis hash字段初始化列表（两处`hashFields`数组）、以及`ITaskCoordinator`的节点注册（本册未展开注册代码本身，在`ZURU_ERP.Base.BusinessCommon.FCM.TaskCoordinator`命名空间下，超出本组directive范围）。

**开发约束（铁律）**：
- 任何新增的"一键式"批处理功能，**必须**参照FCM096的并发锁模式（先查最新批次的`fRunStatus`是否为"1"），不能假设用户不会连续点两次按钮。
- 新增触发某个核算引擎（STKHS/FPHS/StdCost）的入口前，先全仓库grep该引擎的Calculator/CalcHandleService类名，确认没有已存在的调用点会被绕过——本册验证FCM096是唯一入口就是靠这个方法，二开时同样适用。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 存储过程知识边界 | `SP_CoHS_GetRunBatchNo`、10步节点内部实现 | C#层不可见，出问题需要DBA配合排查存储过程 |
| Redis与数据库双写不一致 | `NewStartAsync`先更新数据库再写Redis | 两步之间若进程崩溃，Redis状态与数据库状态可能不同步，前端轮询到的进度可能滞后或错误 |
| `Remind`提醒不阻断 | `Remind`方法只返回提示信息，不由后端强制阻止用户继续 | 依赖前端UI弹窗后用户自行决定是否继续，后端没有硬拦截 |
| FCM095无业务校验 | 全部CRUD空壳 | 理论上可以录入与实际结算无关的钩稽记录，数据可靠性依赖前端流程约束，后端不做防呆 |

## 8 跨模块影响点

- **FCM002标准成本工作台** → 本册的`StdCost_Core.Calculator`是它唯一的计算后端，改动`CalcStdCost`任何一步都会直接影响FCM002产出的标准成本结果。
- **STKHS/FPHS两大引擎** → 通过FCM096的步骤31/41/22分别调用（已在上一组"实际成本引擎"核实确凿证据），本册确认这条链路是唯一触发通道，二开新增自动化功能时必须先查这条已确认的调用关系，不要另起新的绕行入口。
- **GLM总账** → 步骤61"生成凭证"最终收口到GLM013的凭证生成机制（凭证与结账那组已确认三条生成路径），本册未重复展开，只标注这是FCM096流水线与财务链的交汇点。
- **FCM024采购钩稽** → FCM095的日志表`T_Co_HSPur_Hook_Master`与FCM024同属"钩稽"概念族，FCM095被动记录、FCM024主动计算，二开涉及钩稽逻辑时要先确认改的是哪一层。

对应《全局精髓与模块关联册》条目：存储过程知识边界（范式23）、判断"是否存在并行触发路径"的排查方法（本册贡献的新正面案例，建议纳入册C与范式21并列展开）。

## 附录 实体速查表

| 表名 | 归属 | 关键字段 |
|------|------|----------|
| T_Co_HSPur_Hook_Master | FCM095 | fPurHookID/fPurHookCode/fHookDate/fYear/fPeriod/fBukrs |
| T_Co_AutoAC_Master | FCM096 | fCalcDimID/fRunBatchID/fRunBatchNo/fRunStatus/fYear/fPeriod/fBukrs/fAcctPolicyID/fAcctSystemID |
| T_Co_AutoAC_Status | FCM096 | fHSCalcID/fCalcDimID/fStep/fStepStatus/fStartDate/fEndDate |
| T_Co_AutoAC_Item（内存投影，非独立物理表） | FCM096 | fStep/fStepStatus/fStepStTime/fStepEdTime/fRemark |
| T_Co_HS_ZeroCost_PriceRule | FCM096 | fPriceRuleID/fCalcDimID/fSeqNo/fPriceSource/fEnable |
| T_Co_HSCalc_Dimensions | FCM096（引用） | fCalcDimID/fBukrs/fAcctPolicyID/fAcctSystemID |
| T_Co_HSOut_Calc | FCM096（引用） | fCalcDimID/fYear/fPeriod/fHSCalcID |
| StdCost_Entity.ProdMst/BOMMst/BOMItem/RMCostItem/ManuCostItem/MngCostItem/UnitMst/SysPara | StdCost_Core | 全部内存DTO，非落库实体，字段与对应真实表同名但不带SugarTable特性 |
