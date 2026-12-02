# 标准成本要素配置与比较 · 开发实现册

FCM003_StdCostMngFee ｜ FCM004_StdCostMatPurPrice ｜ FCM005_StdCostManuFee ｜ FCM006_StdMFeeRate ｜ FCM007_StdCostmanage ｜ FCM008_StdCostCompare

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《标准成本要素配置与比较 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

六张表分两类：要素配置表落真实物理表，结果/明细/对比表`[SugarTable("", "ZURU_ERP")]`表名为空——是内存传递用的DTO形态实体，不是独立物理表（详见附录）。

| 单据 | 真实物理表 | 落库/仅内存 |
|------|-----------|-------------|
| FCM003管理费 | `t_CSTM_StdMngCostItem` | 落库 |
| FCM004材料采购价 | `t_CSTM_StdRmCostItem` | 落库 |
| FCM005制造费 | `t_CSTM_StdManuCostItem` | 落库 |
| FCM006制费比值 | `t_CSTM_StdMFeeRate` | 落库 |
| FCM007标准成本主表 | 表名为空`[SugarTable("","ZURU_ERP")]` | **不是独立落库实体**，是运算结果的内存/展示形态，真实落库表名在存储过程内（知识边界） |
| FCM007三类明细（Processing/Purchase/SubPart） | 表名均为空 | 同上 |
| FCM008对比表 | 表名为空 | 同上 |

**关键发现**：FCM007主表和三类明细虽然叫"标准成本管理"，但C#层的实体类全部是`[SugarTable("", "ZURU_ERP")]`——它们是`StdCost_Core.Calculator`运算结果或存储过程查询结果映射用的形态类，真实物理表结构不在这几个C#类里，落库表名留白（同第1组FCM002的知识边界处理方式）。

## 2 生命周期与源码深读

### 2.1 FCM003/FCM004/FCM005：Confirm的通用实现（几乎逐字重复）

三张表的`Confirm`方法几乎逐字相同（`FCM003_StdCostMngFeeBusiness.cs`L44-67、`FCM004_StdCostMatPurPriceBusiness.cs`L49-72、对照`FCM005_StdCostManuFeeBusiness.cs`同名方法）：

```
Confirm(param)
  param.fPlantID为空 或 param.fSPeriod为空 → 返回失败"参数不完整"
  Updateable<主表>()
    .SetColumns(fIfConfirm=true, fModifierID=当前用户, fModifier=当前用户名, fModiDate=当前时间)
    .Where(fPlantID==param.fPlantID && fSPeriod==param.fSPeriod)
    .ExecuteCommandHasChangeAsync()
  返回成功
```
【伪代码提炼，逐字源码见FCM003_StdCostMngFeeBusiness.cs L44-67】

业务翻译：这是一次性批量把某工厂某期间的全部记录标记"已确认"，不区分具体是哪些物料，一次操作影响一整批行。三张表各自独立实现了这段几乎相同的逻辑，没有抽到公共基类或Common类——是"机械样板在多个模块间重复"的典型案例，不是伪代码简化导致的重复，源码本身就是重复的。

### 2.2 FCM004.PriceBatchModify：六种来源编码与两处未实现分支

`FCM004_StdCostMatPurPriceBusiness.cs`L79-148：

```csharp
switch (param.fSrcTypeCode)
{
    case "1": //最新采购订单含税价
        break;
    case "2": //最新采购订单不含税价
        break;
    case "3": //最高核价单价
        break;
    case "4": //最低核价单价
        break;
    case "5": //最新核价单价
        break;
    case "6": //上月平均价
        apiResult.success = false;
        apiResult.msg = "暂无此价格";
        return apiResult;
    case "7": //本月平均价
        apiResult.success = false;
        apiResult.msg = "暂无此价格";
        return apiResult;
    default:
        apiResult.success = false;
        apiResult.msg = "来源编码不正确";
        return apiResult;
}
```
原文摘录，L98-122。

业务翻译：`case "1"`到`"5"`的`break`不做任何事，直接往下走到调用存储过程`SP_CSTD_PurPriceBatchModify`（L137）——即这五种来源的实际取价逻辑全部在存储过程内部完成，C#层只是路由校验；`case "6"`/`"7"`则在C#层直接短路拦截，说明这两种来源存储过程侧根本没有实现，**是特性未完工，不是bug掩盖**。存储过程内部逻辑（如何取"最新采购订单含税价"）在C#不可见，知识边界。

### 2.3 FCM005.PriceBatchModify与ImportArtificialPrice

`FCM005_StdCostManuFeeBusiness.cs`的`DoAction`（对照L29-43结构）比FCM004多一个`case "ImportArtificialPrice"`分支，专门批量导入`fCtUp`（人工计价单价）。`PriceBatchModify`同样按`fSrcTypeCode`路由，但业务含义是"批量更新委外加工成本"（注释原文），调用的存储过程与FCM004不同（各自独立的存储过程，非共享）。

### 2.4 FCM007.PlanPriceModify：更新物料财务资料计划单价

`FCM007_StdCostmanageBusiness.cs`L43-84：

```
PlanPriceModify(param)
  param.fPlantID为空 或 param.fSPeriod为空 → 失败"参数不完整"
  组装SugarParameter数组（fPlantID/fSPeriod/fKindCode/fBrandCode/fProdCodeBegin/fProdCodeEnd/UserCode/UserName/RtnTblResult/NeedTran）
  调存储过程 SP_CSTD_PlanPriceModify
  结果集最后一张表若fOK=false → 失败，取fMsg字段
  返回结果
```
【伪代码提炼，逐字源码见FCM007_StdCostmanageBusiness.cs L43-84】

业务翻译：这不是更新FCM007自己的标准成本记录，是把算好的标准成本回写到"物料财务资料"（应该是BDM/物料主数据模块的某个价格字段，具体表名在存储过程内不可见）——即标准成本运算完成后，还需要这一步显式回写才能让物料主数据上的"计划单价"字段同步，不会自动联动，属于知识边界外的耦合点，本册标注但不展开BDM侧细节。

### 2.5 FCM006/FCM008：纯CRUD直通，无自定义DoAction

FCM006全部方法直通`_businessBase`，没有覆写`DoAction`——是本组唯一"连自定义方法都没有"的纯配置表。FCM008同样没有`DoAction`覆写，`Add`/`Update`方法上还留着注释掉的`[CusAction(nameof(AddAop))]`/`[CusAction(nameof(UpdateAop))]`（`FCM008_StdCostCompareBusiness.cs`L28、L41），但目录下**连`AddAop.cs`/`UpdateAop.cs`文件本身都不存在**——不是"特性被注释、类文件还在"的孤儿模式（第九章已记录的死代码形态③），是**特性引用了从未创建过的类**，是该形态的一个变体：连被引用的文件都不存在，比"文件在但不挂载"更进一步的死引用。

## 3 配置消费关系（本组无转单机制，替代为"谁消费这些配置"）

本组六张表没有传统的TransOrder转单过滤器（它们不是流转单据）。真正的消费关系是"谁读取这些配置去做运算"：

| 配置表 | 被消费方 | 消费方式 |
|--------|----------|----------|
| FCM003/FCM004/FCM005/FCM006 | FCM002工作台→`StdCost_Core.Calculator.CalcStdCost` | 通过存储过程`SP_CSTD_GetStdCostData`聚合读取，C#层看不到具体JOIN逻辑（知识边界，第1组已记录） |
| FCM007运算结果 | 后续成本模块（实际成本COFP等，留给后续组） | 作为标准成本基准，用于差异分析 |
| FCM008 | 前端展示对比 | 本组代码范围内未见到写入调用点，留白 |

## 4 审核联动全景

本组无一张表有真正的Audit联动（全部直通基类空壳）。唯一有实际业务效果的"审核类"动作是`Confirm`（软锁定，见2.1），且不产生下游联动——不生成凭证、不触发其他模块动作。这与前面各链条"审核后自动联动生成下游单据"的模式形成明确对比：本组是纯配置维护，不是流转单据，不应该在这里找联动机制。

## 5 Controller与DoAction端点表

| 单据 | Controller | DoAction/专用端点 |
|------|-----------|-------------------|
| FCM003 | `FCM003_StdCostMngFeeController`（`[Route("api/ERP/[controller]/[action]")]`，继承`InitController<T>`） | `Confirm` |
| FCM004 | `FCM004_StdCostMatPurPriceController` | `Confirm`、`PriceBatchModify` |
| FCM005 | `FCM005_StdCostManuFeeController` | `Confirm`、`PriceBatchModify`、`ImportArtificialPrice` |
| FCM006 | `FCM006_StdMFeeRateController` | 无自定义端点，仅标准CRUD |
| FCM007 | `FCM007_StdCostmanageController` | `PlanPriceModify` |
| FCM008 | `FCM008_StdCostCompareController` | 无自定义端点，仅标准CRUD |

Controller全部继承`InitController<TDTO>`，专用端点内部一律转发`business.DoAction(actionName, param)`（与全系统一致的路由机制，MASTER_PROMPT.md第二章已记录，不重复展开）。

## 6 二开指南

**扩展点**：
- 若要补全FCM004/FCM005的"上月/本月平均价"来源，需要在对应存储过程（`SP_CSTD_PurPriceBatchModify`等）里实现取数逻辑，C#层的`case "6"/"7"`拦截需要一并放开。
- FCM008对比表如果要做成真正的"标准成本对比"功能，需要补充写入两个`fStdCostID`明细的调用逻辑与前端左右对照展示，当前Business层完全没有承载这个功能的代码。

**开发约束（铁律）**：
- `Confirm`方法的重复实现（2.1）如果要改动业务规则（比如确认后加硬校验拦截继续编辑），必须同步修改FCM003/004/005三处，不能只改一处。
- `FCM_PriceModifyParam`存在两份独立声明（FCM004.Model与FCM005.Model，见附录），字段结构相同但物理上是两个类，混用会编译失败，二开时注意不要跨模块直接传参。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| DTO跨模块重复声明 | `FCM004_StdCostMatPurPrice.Model.FCM_PriceModifyParam`与`FCM005_StdCostManuFee.Model.FCM_PriceModifyParam` | 两个独立类，字段完全相同（fSPeriod/fPlantID/fSrcTypeCode/fIsCover），命名空间不同不冲突，但维护时容易漏改一处 |
| 文件名与类名不一致 | `FCM004_StdCostMatPurPrice.Model/FCM_BatchModifyPrice.cs`文件内实际定义的类名是`FCM_PriceModifyParam`，不是`FCM_BatchModifyPrice` | 检索代码时按文件名找不到对应类，需按类名搜索 |
| 死特性引用不存在的文件 | `FCM008_StdCostCompareBusiness.cs`L28/L41注释的`[CusAction(nameof(AddAop))]`/`UpdateAop` | 该模块目录下没有`AddAop.cs`/`UpdateAop.cs`，是比"孤儿文件"更彻底的死引用 |
| 功能未完工但无显式标注 | FCM004/FCM005的来源编码6/7 | 仅靠运行时报错"暂无此价格"暴露，代码里没有`// TODO`一类的显式标注，容易被误判为运行环境问题 |
| fSaleFee输入来源缺失 | FCM007主表 | 本组代码范围内找不到任何配置入口给这个字段赋值 |

## 8 跨模块影响点

- **本组→FCM002运算引擎**：FCM003/004/005/006四张表是`StdCost_Core.Calculator`的输入候选，字段变更会影响标准成本运算结果，但具体聚合逻辑在存储过程内（对应《全局精髓与模块关联册》"存储过程知识边界"范式）。
- **FCM007→物料主数据**：`PlanPriceModify`回写物料财务资料的计划单价，是本组少见的、明确点名会影响BDM侧数据的动作。
- **FCM005↔委外采购/委外工单**：`fIfOutMR`委外制程标记与采购链"委外采购"、生产链"委外工单生产侧"是同一业务概念在成本模块的独立记录，字段互不联动，改一处不会同步另一处。
- **FCM007→后续实际成本COFP**：标准成本是差异分析的基准，留给成本模块后续组具体展开分录与差异科目。

对应《全局精髓与模块关联册》条目：物理表/DTO跨项目重复声明范式、存储过程知识边界范式、死代码形态（死引用不存在的文件，第五种变体）（成本链收尾后填入具体编号）。

## 附录：实体速查表

**FCM003_StdCostMngFeeMst**（`t_CSTM_StdMngCostItem`）：fMngCostID(PK)、fSPeriod、fPlantID、fPlantCode(Ignore)、fPlantName(Ignore)、fProdID、fProdCode(Ignore)、fProdName(Ignore)、fRefUID、fKindID(Ignore)、fKindCode(Ignore)、fKindName(Ignore)、fProdSpec(Ignore)、fChartNo(Ignore)、fVersion(Ignore)、fUnitCode、fStdSFee、fStdMngFee、fStdFFee、fIfConfirm、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate。

**FCM004_StdCostMatPurPrice**（`t_CSTM_StdRmCostItem`）：fRmCostID(PK)、fSPeriod、fPlantID、fPlantCode(Ignore)、fPlantName(Ignore)、fProdID、fProdCode(Ignore)、fProdName(Ignore)、fRefUID、fKindID(Ignore)、fKindCode(Ignore)、fKindName(Ignore)、fProdSpec(Ignore)、fChartNo(Ignore)、fVersion(Ignore)、fUnitCode、fPriceInv(Ignore)、fPricePudMax(Ignore)、fPricePudMin(Ignore)、fPricePudNew(Ignore)、fPricePoiNew(Ignore)、fLastMonthPrice(Ignore)、fThisMonthPrice(Ignore)、fStdRmFee、fStdUp、fIfConfirm、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate。

**FCM005_StdCostManuFee**（`t_CSTM_StdManuCostItem`）：fMCostID(PK)、fSPeriod、fPlantID、fPlantCode(Ignore)、fPlantName(Ignore)、fProdID、fProdCode(Ignore)、fProdName(Ignore)、fRefUID、fKindID(Ignore)、fKindCode(Ignore)、fKindName(Ignore)、fProdSpec(Ignore)、fChartNo(Ignore)、fVersion(Ignore)、fMRCode、fMRName、fUnitCode、fStdLabor、fStdMFee、fStdOsFee、fIfOutMR、fCtUnitCode、fCtQty、fCtUp、fIfConfirm、fMaterial、fFinish、fHeatTreatment、fProdCDate、fMFeeRate、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate。

**FCM006_StdMFeeRate**（`t_CSTM_StdMFeeRate`）：fMFeeRateID(PK)、fMRID、fMRCode(Ignore)、fMRName(Ignore)、fMFeeRate、fPlantID、fPlantCode(Ignore)、fPlantName(Ignore)、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate。

**FCM007_StdCostmanage**（表名为空，内存/结果形态）：fStdCostID(PK)、fPlantID、fSPeriod、fEPeriod、fProdID、fProdCode(Ignore)、fProdName(Ignore)、fProdDesc(Ignore)、fRefUID、fUnitCode、fStdCost、fRmFee、fLabor、fMFee、fOsFee、fMngFee、fSaleFee、fFFee、fStatusCode、fStatus、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate、fApproverID、fApprover、fAppDate。

**FCM007_ProcessingCostItem**（本阶加工成本明细，表名为空）：fMCostID(PK)、fPlantID、fSPeriod、fProdID、fProdCode(Ignore)、fProdName(Ignore)、fProdDesc(Ignore)、fRefUID、fUnitCode、fMRCode、fStdLabor、fStdMFee、fStdOsFee、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate。

**FCM007_PurchaseCostItem / FCM007_SubPartCostItem**（外购件/子件成本明细，表名为空，两者字段完全相同）：fStdCostItemID(PK)、fStdCostID、fBOMItemID、fSubProdID、fSubProdCode(Ignore)、fSubProdName(Ignore)、fSubProdDesc(Ignore)、fSubRefUID、fMRCode、fSubUnitCode、fUP、fAmt、fMUP、fOUP、fPUP、fRmUp、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate。

**FCM008_StdCostCompare**（表名为空）：fStdCostItemID(PK)、fStdCostID、fBOMItemID、fSubProdID、fSubProdCode(Ignore)、fSubProdName(Ignore)、fSubProdDesc(Ignore)、fSubRefUID、fMRCode、fSubUnitCode、fUP、fAmt、fMUP、fOUP、fPUP、fRmUp、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate。

**共享参数类**：`FCM_ConfirmParam`（`ZURU_ERP.Base.BusinessModel.FCM`命名空间，全组唯一真正共享的参数类：fSPeriod、fPlantID）；`FCM_PriceModifyParam`（**两份独立声明**：`FCM004_StdCostMatPurPrice.Model`与`FCM005_StdCostManuFee.Model`，字段均为fSPeriod、fPlantID、fSrcTypeCode、fIsCover）；`FCM_PlanPriceModifyParam`（`FCM007_StdCostmanage.Model`，独有：fPlantID、fSPeriod、fKindCode、fBrandCode、fProdCodeBegin、fProdCodeEnd）。
