# MRP运算引擎 · 开发实现册

ZURU_MRP（MRP_Core计算引擎，无独立单据编号）

![计划管理模块功能菜单](../../ERP模块菜单图片/计划管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《MRP运算引擎 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

**本组最重要的架构事实：这套引擎不直接访问数据库。** 全仓库检索`Business\PPM\ZURU_MRP\`目录下的`.cs`文件，没有任何`SqlSugarClient`/`ISqlSugarClient`查询代码，也没有`[SugarTable]`落库特性。`MRP_Entity\`和`MRP_Model\ComputingModel\`下的类全部是纯内存对象（POCO），由调用方（PPM020工作台，下一组内容）把数据库查出来的`DataTable`通过`DbObjConvert.ConvertTableToObjectList<T>`（`MRP_Core\DbObjConvert.cs`）转换成这些对象后传入。

### 1.1 核心对象链（非落库表，纯内存结构）

| 类 | 文件 | 角色 |
|----|------|------|
| `MRPArgs` | `MRP_Model\BasicModel\MRPArgs.cs` | 运算入口参数包，持有原始`DataTable`集合（`dtDemandItem`/`dtInvItem`/`dtPlannedItem`/`dtProdMst`/`dtBOMMst`/`dtBOMItem`/`dtReplaceMst`/`dtReplaceItem`/`dtCalcPara`/`dtPlanPeriod`/`dtCalendar`/`dtSysPara`/`dtProdUnit`） |
| `ObjectData` | 由`MRPArgs.objData`持有 | 转换后的对象列表集合，`InitData`阶段产出 |
| `ObjectDictData` | `MRP_Model\BasicModel\ObjectDictData.cs` | 字典缓存层，`LinkObjData`阶段产出，供O(1)查找代替反复线性扫描 |
| `DemandItem` | `MRP_Entity\DemandItem.cs` | 需求明细，`fSrcType`枚举见册A第2.8节 |
| `ProdMst`/`BOMMst`/`BOMItem`/`InvItem`/`PlannedItem`/`ReplaceMst`/`ReplaceItem`/`PlanPeriod`/`CalcPara`/`SysPara`/`UnitMst`/`CalendarItem` | `MRP_Entity\` | 各类内存快照实体，字段名与真实业务表字段基本一致（如`ProdMst.fLowestBomCode`低阶码、`ProdMst.fPurTypeCode`采购类型） |
| `ProdPlan`→`ProdBatchPlan`→`PeriodPlan`→`PlanItem` | `MRP_Model\ComputingModel\` | 运算过程与结果的四层对象链，见册A第3章 |
| `PrjSolution` | `MRP_Model\ProjectModel\PrjSolution.cs` | 一次完整运算的顶层结果容器 |

### 1.2 真正落库的部分在哪——知识边界

运算结果最终要落到真实数据库表（旧文档提到的`T_PPD_MRP_Result`一类表），但**这一步的SQL全部封装在存储过程里，本组代码不可见**：

```
sqlSugarClient.Ado.UseStoredProcedure().GetDataSetAllAsync("SP_MRPD_GetMRPData", paramList)   // 读五大数据源
sqlSugarClient.Ado.UseStoredProcedure().GetDataSetAllAsync("SP_MRPD_GenEngData", paramList)    // 生成运算用数据
sqlSugarClient.Ado.UseStoredProcedure().GetDataSetAllAsync("SP_MRPD_SaveMRPResult", paramList) // 保存运算结果
```

（证据：`ZURU_ERP.Base\ZURU_ERP.Base.BusinessCommon\MRP\MRPCommon.cs`，`GetMrpDataAsync`方法L105-115附近调用`SP_MRPD_GetMRPData`；`SaveData`相关方法调用`SP_MRPD_SaveMRPResult`，约L166）

**如实标注**：旧09文档描述的"五大数据源=SDM004订单+SDM008预测+INV可用库存+PUM在途+PPM在制"这组具体字段名（`fRequireQty`/`fHaveOrderQty`/`fNeedQty`）**在本组读到的C#代码里找不到对应实体字段**——`DemandItem`/`PlanItem`等内存对象用的是`fDemandQty`/`fGrossRqQty`/`fPlanQty_Demand`/`fPlanQty_Stk`这套字段名。旧文档提到的字段名可能属于持久化结果表（`T_PPD_MRP_Result`），该表的读写SQL在`SP_MRPD_GetMRPData`/`SP_MRPD_SaveMRPResult`存储过程内部，不是C#，本册不越权猜测两套字段名的对应关系，留给未来能读到存储过程源码时核实。

## 2 生命周期与源码深读

### 2.1 计算总入口：CalcMRP（`MRP_Core\Calculator.cs` L133-228）

```
CalcMRP(MRPArgs, out MRPError)
  InitData(...)      // 读数+两轮校验+挂接
    → 不成功 return false
  CalcMRP(out PrjSolution, out MRPError)   // 同名重载，真正的计算主体，定义在Calculator.Calc.cs
    → 不成功 return false
  SaveData(prjSolution, out MRPError)      // 整理成可保存的结构，交还给调用方
    → 不成功 return false
  GC.Collect()  // 显式手动触发GC，清空prjSolution/mObjectData引用
  return true
```

【伪代码提炼，逐字源码见Calculator.cs L133-228】——每一步都记录`CalcTimeInfor`耗时，通过`WriteUIText`事件异步回传界面进度消息，不阻塞计算主线程。

### 2.2 数据初始化：InitData（L240-342）与LinkObjData（L352-1077）

`InitData`内部顺序：`ReadData`（把DataTable转对象列表）→`CheckValidate_AfterReadData`（L1412，检查需求明细/物料/展望期/工作日历四类数据是否非空，**BOM主表的检查代码本身被注释掉**，L1451-1456）→`LinkObjData`（挂接所有对象引用+读取20多个计算参数`CalcPara`/系统参数`SysPara`）→`CheckValidate_AfterLinkObjData`（L1306，检查需求/预计量是否挂上物料、自制件是否有BOM，受`para_MrpRunSelfMadeProdAllowNoBom`参数控制）。

`LinkObjData`（L352起）里第19-20区域（L726-955）是纯粹的参数装配代码——把`CalcPara`（业务计算参数，如`CsdBatchRule`批量调整规则、`CsdItemChange`是否考虑替代关系、`CsdSafeStockQty`是否考虑安全库存等11项）和`SysPara`（系统参数，如`MrpRunPurProdIsExpendBom`采购件是否往下展BOM、`MrpRunSelfMadeProdAllowNoBom`自制件允许无BOM、`IsComInvPrioritizedPlanned`通用库存是否优先给预计量用等6项）分别读进`mObjectDictData`的对应字段，逐条`if (dictXxxPara.ContainsKey(key))`赋值——这是典型的"配置驱动运算分支"写法，二开新增一个开关就是在这里加一段同样的`if`块。

### 2.3 主运算循环：低阶码分组滚算（`Calculator.Calc.cs` L62-250附近）

【伪代码提炼，逐字源码见Calculator.Calc.cs L62-250】
```
按低阶码从小到大取出 lstLowCode
for 每个 iLowCode in lstLowCode:
    if prjSolution.dictProdPlan_fLowestBomCode_ProdKey 不包含该低阶码 → continue
    取出该低阶码下所有 ProdPlan（按ProdKey分组）
    对每个 ProdPlan：
        CalcPORC(...)     // 4.3节：算这个物料本期该产出多少
        （内部会展开子件 DemandItem，挂到更深的低阶码分组里）
    标记该低阶码"已排"（dictHasSchLowCode_fLowestBomCode）
```
真实代码用了`System.Threading.Tasks.Parallel.ForEach`的注释痕迹（L120，当前被注释掉，改成了同步循环），说明这里曾经尝试过并行计算但后来退回单线程——可能是因为同一低阶码内的物料计算之间仍存在共享库存池（MTS公共库存）的并发写冲突风险，属于二开时的风险提示点。

### 2.4 净需求与计划产出量：CalcPORC（`Calculator.PORC.cs` L38-456）

两种批量规则并列实现：`CalcPORC_ByPOQ_Del`（按周期订货量合并，L80）与`CalcPORC_ByROP_Del`（按再订货点，L506）。核心滚算区域（两个方法结构几乎对称）：

```
for 每一期 periodPlan in lstPeriodPlan（按日期顺序）:
    本期期初库存 = 上一期期末余量
    + 计划接收量（本期到货的采购/生产）
    + 上期产出未用量
    = 可用库存POH
    净需求NR = 安全库存 - 可用库存POH（若为正则有缺口）
    if NR > 0 且 有替代料关系:
        尝试整批替代 或 混用替代（4.5节）
    调整本期预计可用库存
if 从第一个出现净需求的期开始:
    按批量规则产生【计划产出量】分摊满足这期及后续期
```
【伪代码提炼，逐字源码见Calculator.PORC.cs L104-457，"净需求NR(含安全库存)=安全库存-可用库存"等region标题为源码原文】

### 2.5 BOM展开与替代料：GetRMatQty（`Calculator.RMat.cs` L32-263）与配套回滚（L264-326）

```
GetRMatQty(prjSolution, periodPlan, out mrpErr)
  if 需要整批替代（L80起）:
      逐个尝试替代料，需整批凑够数量才替换
      失败 → RollbackRMat 回滚库存/预计量/上期产出分配到初态（L264-326）
  else if 允许混用替代（L162起）:
      逐个料替换，允许部分替换
  GenRMatPlanItem_ByPeriodPlan(...)  // L327起：按本期PORC生成子件PlanItem
  GenDemandItem_ByRMat(...)          // L565起：为子件生成DemandItem，供下一低阶码消费
```
【伪代码提炼，逐字源码见Calculator.RMat.cs L32-710】——`fPlanQty_Demand`/`fPlanQty_Stk`两个字段把"满足订单需求的部分"和"满足库存需求的部分"分开记录（源码注释"fyf:20240905，满足需求及库存的都放在一起,用两个字段表示"，L456），是为了后续投放时能分别决定要不要按订单专款专用。

## 3 转单机制（本组等价物：MRP_Core vs MRP_DocAllot 的关系核实）

本组没有传统的"转单"（一张单据审核后自动生成另一张单据），但存在一个此前必须核实的关键疑点：`Business\PPM\ZURU_MRP\`目录下有**两套**同名的`Calculator`/`Calculator.Reader`类——`MRP_Core\`和`MRP_DocAllot\`。全仓库交叉检索调用方，结论确凿：

| 命名空间 | 调用方 | 真实用途 |
|----------|--------|----------|
| `MRP_Core.Calculator` | `Business\PPM\PPM020_MpsMrpWorkbench\...\Actions\MRP_CalculateDataAop.cs`（L11 `using MRP_Core;`，L42 `new Calculator()`，L106 `mrpCalculator.CalcMRP(...)`） | **主MRP净需求运算引擎**，本册讲的就是这一套 |
| `MRP_DocAllot.Calculator` | `Business\PPM\PPM044_DemandKittingAllChkQuery\...\Actions\MRP_DocAllotAop.cs` | **独立存活的"需求齐套检查"子引擎**，服务于PPM044齐套检查查询模块，与本册MRP净需求运算是姊妹关系而非新旧版本关系 |

**结论：两者都活，不是此前反复出现的"死代码孤儿"模式**——这次是刻意拆分成两套职责不同的计算器（一套算"缺多少料"，一套算"能不能凑齐现有的料去生产"），文件/类名雷同容易误判为重复声明，但这次真的是两套独立设计。MRP_DocAllot本身的算法细节留给未来的"齐套检查"专册展开，本册不重复讲。

## 4 审核联动全景

不适用。本组是内存计算类库，没有Audit/Post动作，也没有下游联动——它的"审核联动"等价物是：运算结果被PPM020工作台读取后，由用户在工作台上手动"投放"（生成真正的生产工单/采购申请），投放机制在下一组"MRP工作台与投放"展开。

## 5 Controller与DoAction端点表

本组无独立Controller。`Calculator`类由`PPM020_MpsMrpWorkbench.Business.Actions.MRP_CalculateDataAop`（下一组内容）在内部直接`new Calculator()`并调用其公开方法`CalcMRP(MRPArgs, out MRPError)`，不经过任何HTTP端点或`DoAction`路由——这是一次纯粹的进程内方法调用，请求从PPM020的Controller端点进来后才会触碰到本组代码。

## 6 二开指南

- **扩展新的计算参数**：仿照`LinkObjData`第19-20区域（L726-955）的写法——在`CalcPara`/`SysPara`表里加一行配置，再在这里加一段`if (dictXxxPara.ContainsKey(key)) mObjectDictData.para_XXX = ...`赋值，然后在真正用到这个参数的运算方法里读取`mObjectDictData.para_XXX`。
- **新增替代料策略**：`GetRMatQty`目前只有"整批替代"和"混用替代"两种分支，如果要加第三种策略（比如"优先级替代"），要同时处理好失败时的`RollbackRMat`回滚逻辑，不能只加正向逻辑不加回滚，否则会话失败的运算留下脏数据在内存对象里（虽然不落库，但同一次运算内的后续步骤会读到错误的中间状态）。
- **不要假设`Parallel.ForEach`已启用**——L120处的并行代码被注释，当前是同步单线程循环，如果要重新启用并行，必须先确认同低阶码内的物料是否会竞争同一个MTS公共库存池对象，需要加锁或改成无共享状态的设计。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 显式手动GC | `Calculator.cs` L207 `GC.Collect()` | 每次运算结束手动触发GC，在数据量大、运算频繁的场景下可能造成不必要的STW（Stop-The-World）停顿，建议评估是否真的必要或改为`GC.Collect(0)` |
| 并行计算被禁用但代码痕迹保留 | `Calculator.Calc.cs` L120 | 注释状态的`Parallel.ForEach`如果被误开启，需先确认线程安全性，当前MTS公共库存池对象访问是否有锁保护未在本组代码范围内确认 |
| 关键落库逻辑不可见 | `MRPCommon.cs`（`SP_MRPD_GetMRPData`/`SP_MRPD_SaveMRPResult`等） | 数据读取和结果保存全部依赖存储过程，C#层无法做单元测试覆盖这部分逻辑，任何数据口径问题需要DBA配合排查存储过程 |
| 只读到DataTable为null时静默跳过校验 | `CheckValidate_AfterReadData`（L1412-1483） | 例如BOM主表检查被整段注释，如果上游存储过程哪天不小心漏传BOM数据，运算不会在这一步报错，会带着空BOM继续往下走，只有到`CheckValidate_AfterLinkObjData`里"自制件必须有BOM"这条（受参数开关）才可能被拦下 |

## 8 跨模块影响点

- **上游依赖**：本引擎完全依赖上游（PPM020工作台+存储过程`SP_MRPD_GetMRPData`）喂给它的`MRPArgs`，自身不做任何数据合法性以外的数据源查询——如果销售订单/预测/库存/在途/在制这五类数据在存储过程层面查漏了什么条件，运算引擎无法感知，只会算出一个"看起来正常但输入不完整"的结果。二开排查"MRP算出来的数不对"类问题时，第一步永远是先确认存储过程读上来的`DataTable`本身对不对，不要一开始就扎进`Calculator`的算法代码里找问题。
- **下游消费**：运算结果通过`SaveData`整理后交还给PPM020，再由存储过程`SP_MRPD_SaveMRPResult`落库，最终被计划订单/计划采购单投放机制消费（下一组"MRP工作台与投放"展开）。
- **与替代料方案的关系**：本引擎读取的`ReplaceMst`/`ReplaceItem`是否与生产链已讲过的"工单产品替代"（PPM012_WorkProdReplace，表`T_PPD_Prod_Replace_Master`）是同一套数据，本组代码里的`MRP_Entity\ReplaceItem.cs`/`ReplaceMst.cs`只是内存快照类，字段命名风格不同（`fProdRepID`等），**未在本组范围内确认两者是否读的是同一张源表**，留待"MRP工作台与投放"组核实存储过程`SP_MRPD_GetMRPData`到底查的是哪张替代料表。
- **与计划期间/计划方案的关系**：`PlanPeriod`对象对应PPM014的展望期配置；本组虽然读取`CalcPara`（约40个开关的一部分），但具体是不是就是PPM015方案里配置的那40个开关的完整映射，也未在本组内逐一核对字段名对应关系，留待下一组核实。

## 附录 实体速查表（内存计算对象，非直接落库实体）

| 类 | 关键字段 | 说明 |
|----|----------|------|
| DemandItem | fDemandID/fDemandUID/fSrcType/fSalesOrderNo/fRefCode/fProdID/fNeedDate/fDemandQty/fBOMParentQty/fBOMChildQty/fLossRate/fIfNextLvlDemand/fBOMID/fIfRMat/fPlanMode | 需求明细，`fSrcType`枚举见册A 2.8节，`ProdKey`=`fProdID_fRefUID`组合键 |
| PlanItem | fPlanItemUID/fQty_BaseUnit/fPeriodID/fPeriodDate/fDemandDate_Src/fPlanStDate/fPlanEdDate/fGrossRqQty/fConsDemandQty/fIsConsPlanItem/fPlanQty_Demand/fPlanQty_Stk | 计划产出/分配记录，`fGrossRqQty`=毛需求 |
| ProdMst | fProdID/fProdCode/fLowestBomCode/fPurTypeCode/fUnitCode/fRefUID/dictProdUnit_fAuxUnitCode | 物料内存快照，`fPurTypeCode`取值20/30/40/50/60/70时代表需要BOM的自制类型 |
| BOMMst/BOMItem | fCBomID/ProdKey/fQty/fCProdID/fCUnitCode/fCQty | BOM主/细表内存快照 |
| ReplaceMst/ReplaceItem | fProdRepID/ProdKey/lstItem | 替代料主/细表内存快照 |
| CalcPara/SysPara | fKey/fValue（CalcPara）、fConfCode/fContVal（SysPara） | 运算参数，二者是两套不同的配置来源（业务计算参数 vs 系统参数），键名大小写不敏感（读取时统一`.ToLower()`） |
| MRPArgs | dtDemandItem/dtInvItem/dtPlannedItem/dtProdMst/dtBOMMst/dtBOMItem/dtReplaceMst/dtReplaceItem/dtCalcPara/dtPlanPeriod/dtCalendar/dtSysPara/dtProdUnit | 运算入口参数包，全部是`DataTable`，由上游存储过程结果转换而来 |
