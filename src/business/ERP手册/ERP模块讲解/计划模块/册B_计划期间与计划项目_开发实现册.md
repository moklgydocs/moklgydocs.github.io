# 计划期间与计划项目 · 开发实现册

PPM014_PlanPeriod ｜ PPM015_PlanProject

![计划管理模块功能菜单](../../ERP模块菜单图片/计划管理模块.png)

![ERP系统全局业务流程图](../../流程图/系统流程图.png)

> 流程图目录下没有计划管理模块专属的流程图文件，本册用系统全局流程图代替。

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《计划期间与计划项目 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 PPM014_PlanPeriod（表`T_PPM_Plan_Period_Master`）

```
fPlanPeriodID  int   主键自增
fBukrs         int   公司代码
fCreatorID/fCreator/fCDate/fModifierID/fModifier/fModiDate  标准操作留痕字段
```
`fBukName`（公司全称）是唯一的`IsIgnore`字段，纯展示用。

### 1.2 PPM014_PlanPeriod_Item（表`T_PPM_Plan_Period_Item`）

```
fPlanPeriodItemID  int   主键自增
fPlanPeriodID       int   外键→主表
fBukrs              int   公司代码（明细自己也存一份，Update时会同步覆盖）
fSeqNo               int   时区顺序号
fPeriodCount         decimal  本段时区的周期个数
fPeriodDays           decimal  每个周期的天数
```

### 1.3 PPM015_PlanProject（表`T_PPM_Plan_Project`）

真实落库字段只有：`fPlanPrjID`（主键）、`fBukrs`、`fPlanPrjType`、`fPlanPrjNo`、`fPlanPrjDesc`、`fSysFlag`、`fIfDataCheck`，以及标准操作留痕字段。

**其余约40个字段全部`[SugarColumn(IsIgnore = true)]`**，按业务分组列举（完整清单见附录）：

| 分组 | 字段（节选） |
|------|-------------|
| 需求参数 | ReqGetMode、SrcBillType、CsdPlanPeriod |
| 计算参数 | PlusScrap、CsdStockQty、CsdItemYield、CsdSafeStockQty、CsdWayQty、CsdStockNeedCacu、CsdBatchRule、WayDiffMonths、IfConsiPlannedDate、CsdUseReplaceBill、CsdItemChange、ExpandBOMMod、CsdUseMtsStock |
| 合并参数 | UnionBySOrder、UnionBySOrderItem1、UnionByForecast、UnionByForecastItem1、UnionMultiSrc、POQUnionType、POQBeginDay |
| 投放参数 | CreateObjectBill、RequestMaxRows、RequestDiffDays、RequestMan、UsePlanPrjReqMan、RequestDepart、SelfMakeType、SelfMakeDepart、DestMOStatus、DestPRStatus、RequestSortType、CsdRequestOrderType |
| 其他参数 | AutoCloseDelayFore、CalcMrpLockQty、CalcMrpTrackQty |
| 公式预览用 | PlanQty、PlanOrderQty（对应`FormulaOutput`） |

### 1.4 PPM015_PlanProject_Item（表`T_PPM_Plan_Project_Item`，EAV参数明细）

```
fPlanPrjID  int      主键组成部分，外键→主表
fKey        string   主键组成部分，参数英文名（如"PlusScrap"）
fValue      int      参数取值
fBukrs      int
fSysFlag    bool = false   是否系统内定参数行
fIsDelete   bool = false
```
`PPM015_PlanProject_Item`有两个构造函数重载：`(model, key, value)`用于新增场景（复制`fCreatorID/fCreator/fCDate`），`(key, value, model)`用于更新场景（额外复制修改人信息、把`operate`直接设为`OperateEnum.Update`）——两个构造函数参数顺序故意调换，是区分新增/更新语义的一种编码约定，不看构造函数体单看调用点容易搞混。

### 1.5 T_PPM_Plan_Project_Para_Value（多语言参数标签表，非EAV参数明细）

```
fLangID     int      主键组成部分
fParaKey    string   主键组成部分
fValue      int      主键组成部分
fValueName  string   参数值的短标签
fValueDesc  string   参数值的详细说明文字（GetFormula直接当公式片段用）
fIsDelete   bool
```

### 1.6 Eng_PlanProject_Item（表`ENG_T_PPM_Plan_Project_Item`，MRP运算快照表——与1.4是两张不同的表）

```
fMRPVerNo   string   主键组成部分，MRP运算版本号
fPlanPrjID  int      主键组成部分
fKey        string   主键组成部分
fValue      int
fBukrs      int
fSysFlag    bool
```
**命名空间是`PPM015_PlanProject`但物理表名带`ENG_`前缀，且主键比1.4多了一个`fMRPVerNo`。** 这不是"同表多份声明"的历史遗留问题（本次重写反复见过这类坑），而是一套刻意设计的审计快照机制：每次MRP运算发生时，把当时`T_PPM_Plan_Project_Item`里的参数值原样复制一份、打上运算版本号存进这张`ENG_`表，之后即使有人改了活的配置，也能通过`fMRPVerNo`查到"当时那一次运算到底用了什么参数"。本组代码范围内没有找到写入`ENG_T_PPM_Plan_Project_Item`的具体代码（该逻辑大概率在计划模块第二组的MRP运算引擎里），本册只核实了表结构和主键设计，写入时机留给下一组核实。

### 1.7 PPM015_PlanProject_WareHouse（表`T_PPM_Plan_Project_Stock`，仓库参数）

```
fPlanWareHoseItemID  int   主键自增
fLocID                int   仓库ID（唯一真实落库的业务字段）
fBukrs/fPlanPrjID     int   归属
fSysFlag              bool
```
`fLocCode/fLocName/fPlantCode/fPlantName/fIsDefect/fIsMrp/currRunForMrp`全部`IsIgnore`——即"是否参与MRP"这个看起来最重要的业务字段`fIsMrp`，实际也不落库在这张表上（大概率落在仓库主数据`T_Pub_Warehouse`本身，这里只是引用展示）。`currRunForMrp`是纯请求态字段，只在Add阶段的内存过滤里出现一次，永不落库。

## 2 生命周期与源码深读

### 2.1 PPM014：唯一的业务校验方法

```
private async Task<ApiResult> CheckPlanPeriod(PPM014_PlanPeriodDTO entity)   L274-296
  查询本方案下、本次请求未覆盖的历史时区行 → 按fPlanPeriodID分组求和(fPeriodCount×fPeriodDays)
  加上本次请求的时区行求和
  合计 > 730 → 拦截，PPM014_PlanPeriodOver资源键，参数"2"（年数）
```
Add（L39-50）和Update（L60-87）都先调这个方法。Update在通过校验后还有一段【伪代码提炼，逐字源码见L65-84】：
```
Update(entity)
  校验通过
  若明细里有operate==Add的新行 → GetAddOrUpdateListItem重新分类明细(新增/更新/未变)
  调用基类Update落库
  成功后 → 把本方案下所有明细行的fBukrs批量覆盖为主表当前的fBukrs
```
最后这步"批量覆盖fBukrs"意味着修改公司代码时明细行会跟着联动改，不会出现主表和明细表公司代码不一致的情况——这是显式维护的一致性，不是数据库约束保证的。

其余生命周期方法（Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Import/Export/Post/UnPost/Close/UnClose，L104-236）逐个直通`_businessBase`同名方法，方法体内除`Import`/`Export`外均只有一行注释"在这里添加你的代码..."——这是典型的框架脚手架，从生成之日起就没有业务定制，不属于第十章讲的"死代码"（因为从未挂载过校验意图，只是单纯没定制），但读者不应误以为这些动作对一张配置表有实际业务含义。

### 2.2 PPM015：Add的九段校验（AddAop.cs，L13-480）

`AddAop.Before`是本组代码密度最高的方法，按区块拆解：

```
Before(context)                                                          L13-480
  entity.Mst.fSysFlag = false                                            L23（手工新增强制不是系统内定，防前端伪造）
  【需求参数区】ReqGetMode/SrcBillType必填校验                              L26-40
    fIfDataCheck==true时，校验本公司是否已有另一条标记总检的方案→若有则拦截    L42-51
  【计算参数区】PlusScrap...CsdUseMtsStock共9个必填校验                     L75-176
  【合并参数区】UnionBySOrder/UnionByForecast/UnionMultiSrc/POQUnionType必填  L182-227
    POQBeginDay若填了值 → 转成真实日期，和"最短订货间隔天数"算出的基准日比较  L229-247
      基准日 = 今天 + min(启用状态自制/外购物料的fOrderInterVal)
      POQBeginDay对应日期 > 基准日 → 拦截PPM015_POQBeginDayLtNowDate
  【投放参数区】CreateObjectBill/RequestMaxRows必填校验                     L279-293
    RequestMaxRows > 500 → 拦截（硬编码上限，非配置项）                     L417-423
    校验RequestDepart/SelfMakeDepart必须是本公司状态20的有效部门            L312-349
  【仓库参数区】移除currRunForMrp==false的明细行                            L441-447
  【其他参数区】AutoCloseDelayFore/CalcMrpLockQty/CalcMrpTrackQty必填校验    L452-474
  全部通过 → 把entity.lstItem2逐个塞入PPM015_PlanProject_Item(model,key,value)
```

**反直觉点**：POQBeginDay的校验方向是"不能晚于基准日"（即这个日期必须是过去或今天，不能是未来），这与直觉上"开始日期应该往后设"相反——具体业务含义（POQ=大概是"采购订单/计划订单"周期起算点）需要结合MRP运算引擎实际使用它的地方才能完全讲清楚，本册只如实记录校验方向，不过度推断业务意图。

### 2.3 PPM015：Delete的双重锁（DeleteAop.cs，L13-53）

```
Before(context)
  查方案是否存在 → 不存在拦截
  fSysFlag==true → 拦截"系统设定不允许删除"
  查t_MRPM_JobRunMoniter表是否存在fPlanPrjID=本方案的记录（参数化查询，非拼接）→ 存在则拦截
```
这是本组唯一直接引用MRP运算监控表`t_MRPM_JobRunMoniter`的地方，是计划模块第二组"MRP运算引擎"和本组之间除了参数消费之外的第二条耦合线——运算引擎至少会往这张监控表写运算记录，具体写入时机和字段留给下一组核实。

### 2.4 CommonQuery里的字符串拼接SQL（安全风险，L177-230）

```
CommonQuery(dto)
  若dto.TableName == "PPM015_PlanProject_WareHouse"
    取该表单的原始SQL模板(fSqlFull)
    若无重建标记(fReBuildSql_ByBackEnd为空)
      新增场景（dto.data为空）→ 把模板里的占位条件"10=10"替换成"1=2"（即返回空结果集）
      修改场景 → 从dto.data取出fPlanPrjID/fBukrs
        若拿到了fPlanPrjNo（且非空）→ 用参数化SQL反查真实的fPlanPrjID（这一段是修的，2025-03-12注释标注"避免语法错误，改为参数sql"）
        value为空则设为-1，fBukrs为空则设为-1
        sql = sql.Replace("10=10", $"fPlanPrjID={value} ")        ← 字符串插值拼接
        sql += $" and b.fBukrs = '{fBukrs}'"                       ← 字符串插值拼接，且用单引号包裹
```
`fPlanPrjID`反查那一段已经被开发者主动改成参数化SQL（有明确的修复记录），但紧接着拼进最终查询SQL的两处（`fPlanPrjID={value}`、`fBukrs='{fBukrs}'`）**仍然是原样的字符串插值**，其中`fBukrs`还带单引号包裹——如果`fBukrs`这个值不是严格的数字类型而混入了单引号或SQL片段，存在SQL注入风险。这与质量链已经确认的系统性SQL拼接问题（QMM010/020/030/040的Delete/Audit/UnAudit）是同一类架构惯例的又一实例，说明这个问题不局限于质量模块，至少也出现在计划模块——**建议整体排查`CommonQuery`里所有"取模板SQL后手工替换占位符"的写法，这类写法本身就是高风险模式，不是某一处忘了转义**。

## 3 转单机制

本组两张表都不是流转单据，没有转单过滤器。它们与其他单据的关系是"被下游读取消费"，不是"抛转生成"：

- PPM014的展望期数据，预计被计划模块第二组的MRP运算引擎读取，作为时间轴切分依据（本组未在自身代码范围内找到引用点，留给下一组核实）。
- PPM015的方案参数（`T_PPM_Plan_Project_Item`）和仓库范围（`T_PPM_Plan_Project_Stock`），预计在MRP运算发起时被整体读入，同时向`ENG_T_PPM_Plan_Project_Item`写一份快照、向`t_MRPM_JobRunMoniter`写一条运算记录——这两个写入点的具体代码留给下一组核实，本册只从"读取方一定存在"这一事实倒推消费关系。

## 4 审核联动全景

两张表的Audit/UnAudit均为框架直通空壳（PPM014和PPM015的Business文件里都没有对这两个方法做任何定制），不存在审核联动。

## 5 Controller与DoAction端点表

| 单据 | 端点 | 对应方法 | 说明 |
|------|------|----------|------|
| PPM014 | 标准CRUD端点 | Add/Update/Delete/... | 无自定义DoAction |
| PPM015 | 标准CRUD端点 | Add/Update/Delete/... | Add/Update/Delete挂了Aop |
| PPM015 | `GetFormula`（POST） | `BusinessExt.GetFormula`（静态扩展方法，L18-91） | 输入`FormulaInput`开关组合，拼装出`FormulaOutput`（净需求/计划订单量的文字公式），不做真实计算 |
| PPM015 | `GetConfig`（GET） | `BusinessExt.GetConfig`（L98-113） | 联查`T_DEVP_DataInterFields`+`T_PPM_Plan_Project_Para_Text`+`t_Sys_Language`，按`fFormCode='PPM015_PlanProject'`取字段元数据，是全系统统一的低代码表单元数据机制，非MRP专属 |

## 6 二开指南

- 新增一个MRP行为开关：不需要改`T_PPM_Plan_Project`表结构，在`PPM015_PlanProject`实体上加一个`IsIgnore`属性、在`AddAop`/`UpdateAop`里加校验、在保存时塞进`lstItem2`即可——这是EAV设计带来的扩展便利，但要记得同步往`T_PPM_Plan_Project_Para_Value`补多语言标签，否则`GetFormula`遇到查不到的`fParaKey`会直接抛`First()`未找到异常。
- 铁律：`CommonQuery`里"取模板SQL后手工拼接占位符"这类代码，新增/修改时必须改成参数化查询，不能延续现有的字符串插值写法。
- 铁律：`GetFormula`里`Split(";")`要求`fValueDesc`严格两段，改动这张多语言表的措辞时要保留分号结构，否则线上会直接500。

## 7 技术风险

- **SQL注入**：`PPM015_PlanProjectBusiness.CommonQuery`（L221/223）对`PPM015_PlanProject_WareHouse`表单的查询用字符串插值拼接`fPlanPrjID`和`fBukrs`到原始SQL模板里，`fBukrs`还用单引号包裹——是质量链已确认的系统性SQL拼接问题在计划模块的又一实例，建议一并排查修复。
- **公式预览对基础数据格式的强依赖**：`GetFormula`要求`fValueDesc`严格按分号分两段，格式错误直接抛异常而非降级处理，多语言文案维护需要专人核对。
- **硬编码上限**：展望期总天数上限（730天）、采购申请单最大分录数上限（500）都是代码里的硬编码常量，业务需要调整时必须改代码发版，不是配置项。

## 8 跨模块影响点

本组两张配置表的全部业务价值要等计划模块第二组"MRP运算引擎"才会体现：
- PPM014展望期数据 → 预计决定MRP运算的时间轴切分粒度。
- PPM015方案参数 → 决定净需求公式的每一项因子、需求合并规则、运算结果投放为采购申请/生产工单的具体规则，且每次运算大概率会向`ENG_T_PPM_Plan_Project_Item`写快照、向`t_MRPM_JobRunMoniter`写运算记录（本组已确认这两张表存在并被本组的Delete/实体声明间接引用，具体写入逻辑留给下一组核实）。
- 投放规则里出现的`RequestDepart`/`SelfMakeDepart`两个部门字段，直接关联BDM基础数据模块的部门主数据（`BDM001_DepartMent`），运算结果生成采购申请时大概率会用这两个部门作为默认值——具体是否真的被生产链/采购链已完成的PUM007采购申请册引用，留给未来专项核对。

## 附录 实体速查表

### PPM014_PlanPeriod（T_PPM_Plan_Period_Master）
fPlanPeriodID(PK) / fBukrs / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate

### PPM014_PlanPeriod_Item（T_PPM_Plan_Period_Item）
fPlanPeriodItemID(PK) / fPlanPeriodID / fBukrs / fSeqNo / fPeriodCount / fPeriodDays / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate

### PPM015_PlanProject（T_PPM_Plan_Project，真实落库字段）
fPlanPrjID(PK) / fBukrs / fPlanPrjType / fPlanPrjNo / fPlanPrjDesc / fSysFlag / fIfDataCheck / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate

### PPM015_PlanProject_Item（T_PPM_Plan_Project_Item，EAV参数明细）
fPlanPrjID(PK) / fKey(PK) / fValue / fBukrs / fSysFlag / fIsDelete / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate

### T_PPM_Plan_Project_Para_Value（多语言标签，非本方案专属明细）
fLangID(PK) / fParaKey(PK) / fValue(PK) / fValueName / fValueDesc / fIsDelete / 标准留痕字段

### Eng_PlanProject_Item（ENG_T_PPM_Plan_Project_Item，运算快照）
fMRPVerNo(PK) / fPlanPrjID(PK) / fKey(PK) / fValue / fBukrs / fSysFlag / 标准留痕字段

### PPM015_PlanProject_WareHouse（T_PPM_Plan_Project_Stock）
fPlanWareHoseItemID(PK) / fLocID / fBukrs / fPlanPrjID / fSysFlag / 标准留痕字段（fLocCode/fLocName/fPlantCode/fPlantName/fIsDefect/fIsMrp/currRunForMrp均为IsIgnore）
