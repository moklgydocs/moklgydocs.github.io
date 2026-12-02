# 存货核算引擎 · 开发实现册

ZURU_STKHS（STKHS_Common / STKHS_Core / STKHS_Entity / STKHS_Model）

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《存货核算引擎 · 业务与设计册》与《全局精髓与模块关联册》。

> 本组不是CRUD单据，没有Actions/Controller这类结构，本册第5章"Controller与DoAction端点表"如实说明为"无独立Controller，触发入口未在Business/FCM范围内找到确凿证据"。

## 1 数据实体与表结构

`ZURU_STKHS`没有任何`[SugarTable]`落库实体，`STKHS_Entity`/`STKHS_Model`下全部是纯内存传参类（DTO/计算模型），这一点和`ZURU_MRP`一致。

### 1.1 关键内存实体（STKHS_Entity）

| 类 | 用途 |
|---|---|
| `HSStkOutInSeq` | 出入库序列节点，滚算移动加权平均价的核心数据结构 |
| `StkSeqSrcPur` / `StkSeqSrcPurOut` | 序列节点的采购来源追溯（入/出两个方向） |
| `StkSeqWOIssueItem` | 序列节点关联的工单发料项 |
| `WOIssueItem` / `WOMatSrcPur` | 工单发料项、工单物料的采购来源追溯 |
| `HSPurHookItem` / `HSPurHookItemExp` | 采购钩稽项（对照采购链事实库FCM024采购钩稽） |
| `HSResValMst` / `HSResValItem` | 残值相关（对照成本链已讲过的FCM014残值率配置消费方之一） |
| `POStkItem` | 采购入库存货项 |
| `HSInivDimension` / `HSStkDimensions` | 存货核算维度（多维度分账，公司/仓库/物料等组合键） |
| `BOMItem` / `BOMMst` | BOM展开（与MRP引擎的同名实体是各自独立的内存副本，非共享） |

### 1.2 ACHS子模型（STKHS_Entity\ACHSEntity）

| 类 | 用途 |
|---|---|
| `ExpAllocResult` | 费用分摊结果 |
| `CostExpRel` / `WWCostExpRel` | 成本-费用关系（普通/委外两条线） |
| `EquCoefItem` / `EquCoefItemExp` | 约当系数项（联副产品分配用的换算系数） |
| `WipAllocStdItem` / `WipAllocStdItemExp` | 在制品分摊标准 |
| `WIPExp` / `WIPMatExp` | 在制品费用/物料费用 |
| `ProdGroupItem` | 产品组项（对照FCM033_COFPProdGrp配置，下一组任务） |
| `InOutPutItem` | 投入产出项 |

### 1.3 计算模型（STKHS_Model\ComputingModel）

`StkOutInSeqCalc`/`StkOutInSeqCalcRelate`/`StkOutInSeqCostSource`/`StkOutInSeqExpCalc`/`StkOutSeqCalcFml`/`WeightFml`/`StkInSeqIndex`——这一组是移动加权平均滚算的核心计算模型；`ComputingModel\ACHS\`下的`FPCostCalc`/`FPCostCalcExp`/`FPCostCalcMat`/`FPCostCalcMatItem`是完工产品（FP）成本计算的内存结构（详见册A 2.7节的知识边界说明）。

## 2 生命周期与源码深读

### 2.1 计算总入口 `Calculator.CalcACHS`

```csharp
// Business/FCM/ZURU_STKHS/STKHS_Core/ACHS/ACCalculator.cs L1-40
namespace STKHS_Core
{
    /// <summary>
    /// 实际成本计算器
    /// </summary>
    public partial class Calculator
    {
        #region 计算总入口
        public async Task<STKHSError> CalcACHS(STKHSArgs _STKHSArgs)
        {
            STKHSError mrpErr = new STKHSError { bSuccess = false };
            try
            {
                mCalcHSType = CalcHSType.ACHS;
                mArgs = _STKHSArgs;
                mStTime_Compute = DateTime.Now;
                ...
```

**业务翻译**：这是"实际成本"这一支计算的总入口，接收`STKHSArgs`（喂入的运算参数，与MRP引擎的`MRPArgs`是同一设计范式：外部准备好`DataTable`级别的数据，引擎本身不查库）。`mCalcHSType = CalcHSType.ACHS`说明这个`Calculator`类是`partial class`，同一个类应该还承担"存货核算"（非ACHS）这一支的计算，`CalcHSType`枚举用来区分当前是在算哪一种。

### 2.2 DB访问不在Calculator本体，在Handle/Service包装层

```csharp
// Business/FCM/ZURU_STKHS/STKHS_Core/ACHS/ACCalcHandleService.cs L1-26
using SqlSugar;
using STKHS_Common;
using STKHS_Model.BasicModel;
...
using ZURU_ERP.Base.BusinessModel.FCM.FCM096;
using ZURU_ERP.Base.Model;

namespace STKHS_Core.ACHS;

public partial class ACCalcHandleService
{
    private int CommandTimeOut = 3600; //设置超时时间 1h= 1s*60*60=1小时
    public ACCalcHandleService() { }

    /// <summary>
    /// 实际成本调用计算
    /// </summary>
    public async Task<ApiResult> FPCostHS_DoWork(ReadDataParam param, ISqlSugarClient _db)
    {
        ...
        result = await ReadData_FPCostHS(param, _db);
        ...
```

**业务翻译**：与`ZURU_MRP`纯内存、零DB访问不同，`ZURU_STKHS`的`ACCalcHandleService`/`CalcHandleService`/`PreCalcService`这三个Handle/Service类**真的持有`ISqlSugarClient`并做查询**（`grep`确认这三个文件内有`SqlSugarClient`/`[SugarTable]`相关代码），但注意`_db`是**外部传入的参数**，不是自己创建的连接——调用方（尚未在本组代码范围内找到，见第5章）负责准备好数据库连接，引擎内部只负责"用这个连接查什么、算什么"。`using ZURU_ERP.Base.BusinessModel.FCM.FCM096`这一行是关键线索：`FPCostHS_DoWork`方法用到了FCM096（一键自动核算，成本模块第8组任务）模块的类型，说明**实际成本这一支计算与"一键自动核算"功能有直接的数据结构耦合**，但本组在`Business/FCM096_OneKeyAutoCOHS`目录里反查，没有找到任何反向引用`STKHS`/`ACCalc`/`CalcHandleService`的代码（已grep确认），也没有找到任何地方实例化`ACCalcHandleService`并调用`FPCostHS_DoWork`。

【伪代码提炼，逐字源码见L25-98】
```
FPCostHS_DoWork(param, db)
  读取数据 ReadData_FPCostHS(param, db)
    失败 → 返回"读数出错"
  （后续计算步骤，本组未逐行展开，留给需要时深读）
  返回 ApiResult
```

**知识边界（明确留白，不越权猜测）**：`ACCalcHandleService`/`CalcHandleService`/`PreCalcService`这三个类在`Business/FCM`范围内没有找到任何外部实例化/调用点。可能的触发方式：①通过`ModuleLoader`按字符串名反射加载（本系统已确认的常见跨模块调用方式，如生产链PPM049/PPM052、财务链的凭证生成都用这种方式）；②触发点存在于`Business/FCM`之外的代码区域（如独立的任务调度服务、Web API层）。本册不猜测具体是哪一种，留给下一组"实际成本COFP配置与工作台"从FCM031/096那一侧核实是否能找到反向证据。

### 2.3 出入序列滚算的关键注释

```csharp
// Business/FCM/ZURU_STKHS/STKHS_Model/ComputingModel/StkOutInSeqCalc.cs L139/147/154附近
/// 出库的可能是移动价，平均价，这时出库价与原来是不一样的，所有用多一个字段记录原来的金额
```

**业务翻译**（原文有"所有"应为"所以"的笔误，源码原样摘录不改动）：出库时结转的单价，是当下滚算出来的移动/加权平均价，不是这批货入库时的原始单价，所以数据结构里额外留了一个字段记住"原来的金额"，方便追溯差异。这是理解整个引擎设计动机的关键一句注释。

## 3 转单机制

不适用——本引擎不是单据，没有转单/下推机制。它的"上游"是各业务单据（PUM005采购入库、PPM011完工入库、SDM005销售出库、PPM003/PPM005工单领料/退回）已经产生的交易历史（`T_InvD_TrHistMst/Item`等，物理表按业务语义复用范式已在库存链讲过），"下游"是持久化的存货核算结果表（真实表名在存储过程内，C#侧不可见）。

## 4 审核联动全景

不适用（无Audit生命周期）。

## 5 Controller与DoAction端点表

无独立Controller。`ZURU_STKHS`是纯类库，见2.2节的知识边界说明。

## 6 二开指南

**扩展点**：`Calculator`是`partial class`，新增计算类型（`CalcHSType`枚举扩展）时应遵循现有`CalcACHS`的结构模式（准备`STKHSArgs`→读数→算→存）。

**开发约束（铁律）**：
- 修改`StkOutInSeqCalc`相关的滚算逻辑前，必须理解"移动价/平均价与原始入库价不同"这条设计前提（2.3节），不能假设出库价=入库价。
- `ACCalcHandleService`等Handle类的`_db`连接是外部传入的，不要在这层类里自己创建新连接，否则可能脱离调用方的事务范围。
- 引擎内部实体（`STKHS_Entity`/`STKHS_Model`）与`ZURU_MRP`的同名实体（如`BOMItem`/`BOMMst`/`CalcPara`/`ProdMst`/`ProdUnit`/`SysPara`/`CheckDataLog`）是两套独立声明，不能假设改一处另一处也会同步生效——这是本系统"同名类分属不同命名空间各自独立"范式的又一实例。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 触发入口不可见 | `ACCalcHandleService`/`CalcHandleService`/`PreCalcService` | 本组代码范围内找不到外部调用点，二开时排查"这个引擎什么时候被谁调用"要跨出`Business/FCM`范围找 |
| 长超时命令 | `ACCalcHandleService.cs`L16 `CommandTimeOut=3600`（1小时） | 说明这套计算在数据量大时可能运行很久，二开/排障时要留意超时配置是否需要联动调整 |
| 与FCM096强耦合但反向无引用 | `ACCalcHandleService.cs`引用`ZURU_ERP.Base.BusinessModel.FCM.FCM096`命名空间 | 单向依赖，修改FCM096的DTO结构有可能悄悄影响这个从未被反向grep到的计算类，建议变更FCM096模型前先全局搜索`STKHS`引用 |

## 8 跨模块影响点

- **对生产链**：《完工入库与报废》册留白的"真正的完工成本在月末FCM核算才产生"，其内存结构（`FPCostCalc`系列）确认存在于本引擎的ACHS子模块下；具体触发时机仍留给下一组核实。
- **对库存链**：《盘点与盈亏》册引用的`StockCommon.CalcAmt`加权平均成本、生产链《完工入库与报废》册的`GetSVProdPrice`，两者与本引擎`StkOutInSeqCalc`是不是同一套滚算逻辑的具体调用关系，本组未能在代码里直接串联（`StockCommon`/`GetSVProdPrice`所在文件不在本组代码范围），留待需要时专项核实，不在本册臆断。
- **对成本链下一组**：`ACCalcHandleService`与`FCM096_OneKeyAutoCOHS`的单向命名空间依赖，是下一组排查"一键自动核算是否存在类似ADM025重复路径风险"时的重要线索起点。

## 附录 实体速查表

| 类别 | 关键类 |
|------|--------|
| 出入序列 | `HSStkOutInSeq`、`StkOutInSeqCalc`、`StkOutInSeqCalcRelate`、`StkOutInSeqCostSource`、`StkOutInSeqExpCalc`、`StkOutSeqCalcFml`、`StkInSeqIndex`、`WeightFml` |
| 来源追溯 | `StkSeqSrcPur`、`StkSeqSrcPurOut`、`StkSeqWOIssueItem`、`WOIssueItem`、`WOMatSrcPur`、`POStkItem` |
| 采购钩稽/残值 | `HSPurHookItem`、`HSPurHookItemExp`、`HSResValMst`、`HSResValItem` |
| 维度/初始化 | `HSInivDimension`、`HSStkDimensions`、`HSStkInit` |
| 委外专线 | `WWMatCost`、`WWStkInInfo`、`WWCostExpRel` |
| ACHS实际成本子模型 | `FPCostCalc`、`FPCostCalcExp`、`FPCostCalcMat`、`FPCostCalcMatItem`、`ExpAllocResult`、`CostExpRel`、`EquCoefItem`、`EquCoefItemExp`、`WipAllocStdItem`、`WipAllocStdItemExp`、`WIPExp`、`WIPMatExp`、`ProdGroupItem`、`InOutPutItem` |
| 汇率/差异 | `ExchangeRate`、`CurrAmtDecimal`、`PurInvRecDiff`、`SettledDiffAlloct`、`SettledDiffAlloctItem` |
| 基础/日志 | `SysPara`、`CalcPara`、`CheckDataLog`、`CalcLog`、`CalcTimeInfor`、`DateIndexRange`、`STKHSError`、`STKHSLog` |
