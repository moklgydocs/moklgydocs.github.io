# MRP工作台与投放 · 开发实现册

PPM020_MpsMrpWorkbench ｜ PPM022_MpsMrpDemand ｜ PPM023_MpsMrpMakePlan ｜ PPM024_MpsMrpPurPlan

![计划管理模块功能菜单](../../ERP模块菜单图片/计划管理模块.png)

> 计划链v4.0重写至此收尾（不含齐套检查PPM044等查询类子模块）。

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《MRP工作台与投放 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 PPM020工作台——无独立业务实体

`PPM020_MpsMrpWorkbench.cs`本身几乎是空壳DTO，真正承载数据的是MRP运算的中间/结果表（见上一组《MRP运算引擎》册附录）和`t_PPD_MRPSelOrdMst`（指定需求单据选单表，字段：`fMRPSelID`/`fPlanPrjID`/`fBukrs`/`fSrcType`/`fOrdID`/`fOrdItemID`/`fOrdNo`/`fOrdSNo`/`fProdID`/`fRefUID`/`fProdCode`/`fNeedDate`/`fDemandQty`/`fUnitCode`）。

### 1.2 PPM022需求管理——纯查询，读的是运算结果表

无独立落库实体，`CommonQuery`按`TableName`路由到三种查询：
- `PPM022_MpsMrpDemandList`：查`T_PPD_MRPRST_PeriodPlan`（时区计划汇总）
- `PPM022_MpsMrpDemandBelow`：查`T_PPD_MRPRST_PlanItem`（下阶需求，即BOM展开后子件需求）
- 上阶需求：走`_businessBase.CommonQueryAsync`默认查询

### 1.3 PPM023生产计划/PPM024采购计划——共表，靠fPlanOrdType分流

两个模块共用同一张运算结果表`T_PPD_MRP_Result`（对应类`PPM023_MpsMrpMakePlan`/`PPM024_MpsMrpPurPlan`，字段基本一致，各自类只是Business层校验规则不同）：

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fPlanOrderID/fPlanOrderNo | 计划订单主键/编号 | 落库 |
| fPlanOrdType | 1=采购计划 2=生产计划 | 落库，两模块靠这个字段过滤各自数据 |
| fRequireQty/fPlanQty/fPutInQty/fHaveOrderQty | 毛需求/建议投放/累计投放数量 | 落库 |
| fBaseRequireQty等一组Base前缀字段 | 基本单位换算后的对应数量 | 落库，与`fUnitQty`/`fBaseUnitQty`配合换算 |
| fIsSplit/fNewPlanOrderID/fNewPlanOrderNo | 拆分/合并标记 | 落库 |
| fOrgSalesOrderID/fOrgSFOrderID/fSalesOrderNo_MRP/fRefCode_MRP | 需求穿透字段 | 落库，投放时原样传递给下游单据 |
| fDstOrderNo | 投放生成的目标单据号 | 落库，投放后回填 |
| fCloseType/fCloseCode/fIsMrpClosed | 结案方式/结案状态/业务关闭 | 落库 |

## 2 生命周期与源码深读

### 2.1 PPM020.MRP_CalculateData——运算触发的完整状态机

```
MRP_CalculateData(param)
  校验 fPlanPrjID/fSchStTime/fBukrs 非空
  → ValidRunMoniterAsync：查t_MRPM_JobRunMoniter，若1小时内有未完成(fEng_Status!='C')的同公司版本 → 拦截
  → 若通过：UPDATE t_MRPM_JobRunMoniter SET fEng_Status='S',fEng_StTime=getdate()...（标记开始计算）
  → 若fConfirm未指定 且 fMRPVerNo已存在：
      查该版本已有需求笔数(GetDemandCountAsync) > 0 → 返回202弹窗"是否重新读取数据"
  → fConfirm==1（重取）：GenerateEngineDataAsync升版重取 → 拿到新fMRPVerNo → MrpCalculate运算
  → fConfirm!=1（沿用旧版本数据）：直接MrpCalculate运算
  finally：若失败 → ModifyRunMoniter标记fEng_Status='C'（释放锁）
```
【伪代码提炼，逐字源码见`PPM020_MpsMrpWorkbenchBusiness.cs`L313-450】

### 2.2 MRP_CalculateDataAop.MrpCalculate——真正调用运算引擎的地方

```
MrpCalculate(param)
  1.ReadData(param)：
      mrpCommon.CheckEngineDataAsync（数据预检，调SP_MRPD_CheckData_AfterGenEngData）
      mrpCommon.GetMrpDataAsync（真正取数，调SP_MRPD_GetMRPData，L105-140见上一组）
      成功后再一次UPDATE t_MRPM_JobRunMoniter（fEng_Status='S'）
  2.把15张DataTable按顺序装进ApsDataTableData（需求/预计量/库存/物料/单位/BOM主/BOM细/替代料主/替代料细/计算参数/展望期/工作日历/系统参数/单位精度/预检结果）
  3.mrpCalculator.CalcMRP(_APSArgs, out apsErr)  ← 调用MRP_Core.Calculator（上一组已详细讲解）
  4.SaveData：把运算结果（9张结果DataTable：时区计划/总明细/合并来源/计算耗时/库存占用/预计量占用/替代料/产出占用/笔数统计）
      建临时表(sTbl_xxx+随机后缀) → BulkCopy写入临时表 → mrpCommon.SaveMRPResultAsync（存储过程SP_MRPD_SaveMRPResult搬到正式表）
      → mrpCommon.SaveToMRPResultAsync（存储过程SP_MRPD_MRPRST_ToResult，专门处理T_PPD_MRP_Result这张字段多的表）
  5.AddRouteProdAsync（新增MRP附加委外工艺物料）
  【暂时不启用】AutoTransOrder整段调用被注释——见第7章技术风险
```
【伪代码提炼，逐字源码见`Actions\MRP_CalculateDataAop.cs`L45-163】

**关键判断：为什么用临时表中转而不是直接写正式表？** `SaveData`方法用GUID+时间戳拼出唯一临时表名（`sFixed`变量），先建临时表、BulkCopy写数据，再统一调存储过程搬到正式表，finally块里无论成败都drop掉临时表。这样设计是为了让大批量结果数据的写入过程可以用`BulkCopyAsync`（比逐行Insert快得多），同时避免直接对正式表做大批量操作造成锁表。

### 2.3 PPM023.PlanPutIn——投放到生产工单的完整链路

```
PlanPutIn(param)
  校验：业务未关闭、已审核(fStatusCode==20)、未结案、fPlanQty>0、累计投放<建议投放
  取基本数据：工单类型(BDM034_WorkOrderType)、BOM主表(T_Pub_CustBom)、物料、工艺路线、销售订单/预测单、项目编号规则
  GetTopLevelPlanOrderAsync（调存储过程SP_MRPD_GetTopLevelPlanOrd找顶层计划订单）
  按(公司,车间,加工商,BOMID,是否顶层,顶层工单号,项目编号,是否委外)分组：
    每组构造一个PPM001_WorkOrderMulti主表 + 明细行数组
    fPurTypeCode=="30" → outWorkOrderBiz(PPM002_OutWorkOrderMultiDTO).Add(...)（委外，校验加工商/车间必填）
    否则 → workOrderBiz(PPM001_WorkOrderMultiDTO).Add(...)
    成功后：原PPM023行回填fDstOrderNo、自动结案(fCloseType=1/fCloseCode=40)、fHaveOrderQty=fPlanQty
  若需要更新顶层工单号：UPDATE T_PPD_Work_Order_Master...（原生SQL批量回写）
```
【伪代码提炼，逐字源码见`PPM023_MpsMrpMakePlanBusiness.cs`L1210-1715】

**关键代码片段（委外校验，L1444-1463）**：
```csharp
if (group.Key.fPurType == true) //委外
{
    ...
    if (workRequest.fVdrID == 0) { msg = "请维护加工商再投放！"; return }
    if (workRequest.fWorkShop == 0) { msg = "请维护生产车间再投放！"; return }
}
```

### 2.4 PPM024.PlanPutIn——投放到采购申请的链路（结构对称，目标不同）

同样的分组+校验模式，最终调用`provider.GetBusiness<PUM007_PurRequestDTO>().Add(...)`（`PPM024_MpsMrpPurPlanBusiness.cs`L1429/L1668）生成采购申请单，编号临时用`GetTempCode("PUM007")`占位，真正的单号规则在PUM007自己的Add流程里生成（详见采购链《采购申请询价与核价》册）。

## 3 转单机制

本组没有传统意义上的"上下游过滤器SQL"（那是给"选单"用的），投放动作是**直接构造目标实体对象再调用其Add方法**，等价于"程序化新增一张单据"，字段映射关系见下表（生产计划→生产工单）：

| 源字段（PPM023/024，即T_PPD_MRP_Result） | 目标字段（PPM001_WorkOrderMulti_Item） | 映射关系 |
|---|---|---|
| fProdID/fRefUID | fProdID/fRefUID | 直接复制 |
| fPlanQty - fHaveOrderQty | fQty | 本次实际投放数量=建议量减已投放量 |
| fBomID | fBomID | 直接复制 |
| fSalesOrderNo_MRP | fSalesOrderNo | 需求穿透：来源销售订单号原样带过去 |
| fOrgSFOrderID | fSFOrderID | 需求穿透：来源预测单ID |
| fPlanBeginDate/fPlanEndDate | fPlanStartDate/fPlanFinishDate | 直接复制 |
| fPlanOrderID/fPlanOrderNo | fPlanOrderID/fPlanOrderNo | 回溯到计划订单本身，保留反查路径 |
| （固定）true | fIsMrp | 标记这张工单来自MRP投放，不是手工新建 |

采购计划→采购申请的映射逻辑类似，直接读`PPM024_MpsMrpPurPlanBusiness.cs`对应代码段，字段目标改为PUM007的Item结构，不再重复列举。

## 4 审核联动全景

本组四个模块的"审核"语义与常规单据不同：

| 模块 | Audit联动 | UnAudit闸门 |
|------|-----------|-------------|
| PPM020 | 无（不是单据，不走Audit） | 无 |
| PPM022 | 无（纯查询） | 无 |
| PPM023 | Audit前先校验日期合理性（`ValidNeedDate`），无下游联动 | `fDstOrderNo`非空（已投放）→硬拦截；`fCloseType==1`（已自动关闭）→硬拦截 |
| PPM024 | 同PPM023 | 同PPM023 |

**投放（PlanPutIn）不是标准Audit/Post动作，是自定义DoAction**，但产生的效果比Audit更彻底：投放成功直接跳过"审核后还能反审核"的常规可逆性，因为投放同时触发自动结案，双重锁死。

## 5 Controller与DoAction端点表

| 模块 | DoAction | 业务含义 |
|------|----------|----------|
| PPM020 | MRP_CalculateData | 触发一次MRP运算 |
| PPM020 | MRP_AppointOrderSelected | 查询本方案的ReqGetMode配置 |
| PPM020 | MRP_AppointDemandOrder | 查询可勾选的销售/预测订单候选列表 |
| PPM020 | MRP_AppointOrderSave | 保存用户勾选的指定需求单据 |
| PPM020 | MRP_StockUnLock | 解锁MRP占用的库存额度 |
| PPM022 | GenerateEngineData | 重新生成/预检运算数据（不实际运算） |
| PPM023 | PlanMerge | 生产计划合并 |
| PPM023 | PlanSplit | 生产计划拆分 |
| PPM023 | PlanPutIn | 投放为生产工单/委外工单 |
| PPM023 | GetDataByOperate | 批量操作开窗数据源 |
| PPM024 | PlanMerge/PlanSplit/PlanPutIn | 采购计划的合并/拆分/投放，逻辑结构与PPM023对称 |

三个模块的Controller都是薄封装，直接把`action`+`param`转发给Business层的`DoAction`方法，没有额外业务逻辑。

## 6 二开指南

**扩展点清单**：
- 若要启用"运算完成自动投放"，需要取消`MrpCalculate`方法内`AutoTransOrder`调用的注释，并确认PPM015方案里`CreateObjectBill`/`MRP_IfDataCheck`/`RequestMaxRows`/`RequestDiffDays`/`DestMOStatus`/`DestPRStatus`这几个Key在`Eng_PlanProject_Item`表里都有正确配置——启用前务必先在测试环境跑一版小批量数据确认分页投放逻辑（`_PageSize`/`_PageIndex`循环）没有问题。
- 合并/拆分的分组条件（`PlanMerge`里那一长串`GroupBy`字段列表）如果要新增分组维度（比如按供应商），必须同时改`PlanMerge`和涉及的校验，否则会出现"看起来能合并但实际数据不一致"的脆弱合并。

**开发约束（铁律）**：
- 投放逻辑必须走目标单据（PPM001/PPM002/PUM007）的正式Business层Add方法，不能为了性能直接拼SQL插表——本组的实现方式本身是范例，不要在后续需求里退化成直接插表（对照生产链PPM034的反面教训）。
- `t_MRPM_JobRunMoniter`的加锁判断（1小时超时）如果要改，必须同时考虑ADM025一键自动生成模块是否也在用同一把锁，避免两条流水线互相踩踏。

## 7 技术风险

- **自动投放死代码**：`AutoTransOrder`方法完整实现却在唯一调用点被整段注释（`MRP_CalculateDataAop.cs`约L126-144），是范式4"判断启用/停用要看调用点"的又一实例——但这次是反向确认：读代码时一开始容易以为PPM015的`CreateObjectBill`开关真的会生效，实际不会。
- **系统性SQL字符串拼接问题的再次印证**：本组至少三处发现字符串插值/拼接SQL而非参数化查询——①`MRP_CalculateDataAop._SaveMRPCalcLog`（L430-433，`string.Format`拼`exec SP_MRPD_SaveMRPCalcLog...`）②`MRP_CalculateDataAop.SaveData`结尾处的日志写入SQL（L982-995，同样`string.Format`）③`PPM022_MpsMrpDemandBusiness.GetQueryWhereSql`（L253-304，多个查询条件字段直接字符串拼接，如`fProdCode like '%{fProdCode}%'`）。这与质量链、计划链第一组已确认的系统性SQL拼接问题是同一类架构惯例，本组再添三个实例，建议排查范围进一步扩大到MRP相关代码。
- **双流水线协同风险**：人工投放路径（本组）与ADM025全自动路径都会创建工单/采购申请/领料单，两条路径目前没有互斥机制，理论上存在同一批MRP结果被两条路径重复投放的风险（虽然`fDstOrderNo`已投放会挡住PPM023/024这边重复投放，但如果ADM025走的是完全独立的存储过程直接生成，是否检查`fDstOrderNo`需要在ADM025专册里核实）。

## 8 跨模块影响点

- 投放生成的生产工单/委外工单，其字段构造方式（Multi批量体系、fIsMrp标记）直接对应生产链《生产工单》《委外工单生产侧》两册讲过的机制，本组是那两册"工单从哪来"的答案之一。
- 投放生成的采购申请单，走的是采购链《采购申请询价与核价》册讲过的PUM007正式Add流程，会触发PUM007自己的全部校验（如权责分离字段等），本组不重复那些规则。
- `ADM025_OneKeyAutoCreate`模块引用了本组之外的委外分支处理和替代料表（`T_PPD_Prod_Replace_Master`），若后续要写ADM025专册，需要回链本组的PlanPutIn机制作为对照基准。

## 附录 实体速查表

**T_PPD_MRP_Result（PPM023/PPM024共表核心字段）**

| 字段 | 中文含义 |
|------|----------|
| fPlanOrderID / fPlanOrderNo | 计划订单ID/编号 |
| fPlanOrdType | 1采购计划 2生产计划 |
| fBukrs | 公司 |
| fProdID / fRefUID / fProdCode | 物料ID/参考单位/物料编码 |
| fBomID | BOM主键 |
| fPurTypeCode | 采购类型（10外购/20自制/30委外/60配置） |
| fRequireQty / fPlanQty / fPutInQty / fHaveOrderQty | 毛需求/建议订单/建议投放/累计投放数量 |
| fNeedDate / fPlanBeginDate / fPlanEndDate | 需求日期/建议开工/建议完工日期 |
| fIsSplit / fNewPlanOrderID / fNewPlanOrderNo | 拆分标记/合并去向 |
| fOrgPlanOrderID / fOrgPlanOrderNo | 拆分来源（原计划订单） |
| fOrgSalesOrderID / fOrgSFOrderID / fSalesOrderNo_MRP / fRefCode_MRP / fOrdSNo_MRP | 需求穿透字段族 |
| fDstOrderNo | 投放生成的目标单据号 |
| fCloseType / fCloseCode / fIsMrpClosed | 结案方式/结案状态/业务关闭标记 |
| fIsMRPLockFlag | 是否锁单（锁单后不能合并/拆分） |
| fMRPVerNo / fMrpRunID | 所属运算版本号/批次 |
| fVdrID / fDepartID | 委外加工商/生产车间（委外分支必填） |
