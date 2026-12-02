# 检验方案与检验项目 · 开发实现册

QMM020_QualityScheme ｜ QMM030_QualityChkItem

![品质管理模块功能菜单](../../ERP模块菜单图片/品质管理模块.png)

![ERP系统全局业务流程图](../../流程图/系统流程图.png)

> 流程图说明：无专门的品质管理模块流程图文件，用系统全局流程图占位。

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《检验方案与检验项目 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 检验方案主表 T_QMM_Quality_Scheme（实体 QMM020_QualityScheme.cs）

| 字段 | 类型 | 落库/计算 | 说明 |
|------|------|-----------|------|
| fQcID | int（主键，自增） | 落库 | — |
| fQcCode | string（必填） | 落库 | 方案编号 |
| fQcName | string（必填） | 落库 | 方案名称 |
| fQualityStdID | int | 落库 | 质量标准外键 |
| fValidDate/fInvalidDate | DateTime | 落库 | 生效/失效日期 |
| fIsValid | bool | 落库 | 是否失效 |
| fIsDefault | bool | 落库 | 是否默认，全局唯一（见2.2） |
| fRemark | string | 落库 | 备注 |
| fEnable | bool | 落库 | 是否启用 |
| fStatusCode | int（必填） | 落库 | 状态代码 |
| fStatus | string | 落库 | 状态文本 |
| fCreatorID/fCreator/fCDate | — | 落库 | 标配审计字段 |
| fModifierID/fModifier/fModiDate | — | 落库 | 标配审计字段 |
| fApproverID/fApprover/fAppDate | — | 落库 | 标配审核人字段 |
| fEnableID/fEnableNa/fEnableDate | — | 落库 | 启用操作人字段 |

### 1.2 检验方案明细 T_QMM_Quality_Scheme_Item（实体 QMM020_QualitySchemeItems.cs）

| 字段 | 类型 | 落库/计算 | 说明 |
|------|------|-----------|------|
| fQcItemID | int（主键，自增） | 落库 | — |
| fQcID | int（必填） | 落库 | 所属方案 |
| fSeqNo | int（必填） | 落库 | 序号 |
| fQCKItemID/fQCKItemCode/fQCKItemName | int/string/string | 落库 | 引用检验项目（快照复制，非实时联表） |
| fAnalysisMethodID | int | 落库 | 分析方法 |
| fAnalysisMethodDesc | string | **IsIgnore不落库** | 分析方法描述，查询时临时拼接 |
| fIsEmphasesChk | bool | 落库 | 是否重点检查 |
| fLowerLimit/fLowerLimitQty/fLowerTolerance | string/decimal/decimal | 落库 | 规格下限（自由文本/定量/公差） |
| fLowerLimitID/fLowerLimitOtherID | int | 落库 | 规格下限（定性/其他，外键） |
| fLowerLimitDesc/fLowerLimitOtherDesc | string | **IsIgnore不落库** | 对应描述 |
| fUpperLimit/fUpperLimitQty/fUpperTolerance | string/decimal/decimal | 落库 | 规格上限（同下限结构） |
| fUpperLimitID/fUpperLimitOtherID | int | 落库 | 规格上限（定性/其他） |
| fUpperLimitDesc/fUpperLimitOtherDesc | string | **IsIgnore不落库** | 对应描述 |
| fQCBasisID | int | 落库 | 默认检验依据 |
| fQCInstrument | string | 落库 | 检验工具（自由文本） |
| fQCInstrumentID | int | 落库 | 检验仪器（外键） |
| fQCInstrumentDesc | string | **IsIgnore不落库** | 对应描述 |
| fQCMethodID | int | 落库 | 检验方法 |
| fQCMethodDesc | string | **IsIgnore不落库** | 对应描述 |
| fQCOtherID1/fQCOtherID2 | int | 落库 | 其它检验依据 |
| fQCUnitCode | string | 落库 | 单位 |
| fSampStdID | int | 落库 | 抽样标准外键（对应主数据表未在本组范围内出现） |
| fTargetID/fTargetQty/fTargetOtherID/fTargetValue | int/decimal/int/string | 落库 | 目标值（定性/定量/其他/通用文本四路并存） |
| fTargetDesc/fTargetOtherDesc | string | **IsIgnore不落库** | 对应描述 |
| fIsUse | bool | 落库 | 本行是否启用（决定是否进入4.2的设备验收单生成范围） |
| fRemark | string | 落库 | 备注 |
| fCreatorID/fCreator/fCDate、fModifierID/fModifier/fModiDate | — | 落库 | 标配审计字段 |

### 1.3 检验方案多语言文本 T_QMM_Quality_Scheme_Text（实体 T_QMM_Quality_Scheme_Text.cs）

复合主键`(fLangID, fQcID)`，存`fQcCode`/`fQcName`/`fRemark`按语言的本地化文本，与主表的默认语言字段并存。

### 1.4 检验项目主表 T_QMM_Quality_Check_Item（实体 QMM030_QualityChkItem.cs）

| 字段 | 类型 | 落库/计算 | 说明 |
|------|------|-----------|------|
| fQCKItemID | int（主键，自增） | 落库 | — |
| fQCKItemCode/fQCKItemName | string（必填） | 落库 | 项目编码/名称 |
| fQCBasisID | int | 落库 | 默认检验依据 |
| fAnalysisMethodID | int（必填） | 落库 | 分析方法 |
| fAnalysisMethodDesc | string | **IsIgnore不落库** | — |
| fQCMethodID | int | 落库 | 检验方法 |
| fQCMethodDesc | string | **IsIgnore不落库** | — |
| fQCInstrument | string | 落库 | 检验工具（自由文本） |
| fQCInstrumentID | int（必填） | 落库 | 检验仪器（外键，强制关联） |
| fQCInstrumentDesc | string | **IsIgnore不落库** | — |
| fSampStdID | int | 落库 | 抽样标准 |
| fSampStdCode/fSampStdName | string | **IsIgnore不落库** | — |
| fQCUnitCode | string | 落库 | 单位 |
| fIsEmphasesChk | bool（必填） | 落库 | 默认是否重点检查 |
| fQCOtherID1/fQCOtherID2 | int | 落库 | 其它检验依据 |
| fQty | decimal（必填） | 落库 | 默认检验数量 |
| fDefectID | int | 落库 | 缺点代码 |
| fDefectDesc | string | **IsIgnore不落库** | — |
| fRemark | string | 落库 | 备注 |
| fCreatorID/fCreator/fCDate、fModifierID/fModifier/fModiDate | — | 落库 | 标配审计字段 |

**关键观察**：检验项目主表没有任何上下限/目标值字段——判定标准只存在于1.2的方案明细表，是本组两张表分工的核心证据。

## 2 生命周期与源码深读

### 2.1 QMM020_QualitySchemeBusiness.Add/Update：唯一有自定义逻辑的两个方法

`QMM020_QualitySchemeBusiness.cs`（L31-88）：

```
【伪代码提炼，逐字源码见L31-61（Add）、L68-88（Update）】
Add(entity)/Update(entity):
  若 entity.Mst.fIsDefault == true → 调用ExistDefault校验，失败则直接返回
  （仅Add）为每条明细行填充 fCDate/fCreatorID/fCreator
  调用 _businessBase.Add/Update(entity) 落库
  成功后 → 调用 UpdateText(entity) 同步多语言文本
```

`ExistDefault`（L94-105）：

```csharp
var haxDefult = await _dal.Db.Queryable<QMM020_QualityScheme>().With(SqlWith.NoLock).Where(r => r.fIsDefault == true)
    .WhereIF((entity.Mst.fQcID ?? 0) > 0, r => r.fQcID != entity.Mst.fQcID).AnyAsync();
if (haxDefult)
{
    result.success = false;
    result.msg = "已存在默认的质检方案，请确认";
}
```

业务翻译：`WhereIF`只在编辑场景（`fQcID>0`）才排除自己这一行，新增场景（`fQcID`为空或0）不排除任何行，直接查全表是否已有`fIsDefault=true`的记录——这条校验对新增和编辑都生效，保证任意时刻全表最多一条默认方案。

`UpdateText`（L111-126）：把主表的编号/名称/备注映射（`MapToT_QMM_Quality_Scheme_Text`扩展方法）成多语言文本行，按`(fQcCode, 当前语言ID)`查是否已存在，存在则Update、不存在则Insert——是标准的"主表变更同步多语言影子表"模式，没有事务包裹（Add落库成功后再单独执行这一步，中间失败会导致主表已保存但多语言文本未同步）。

### 2.2 QMM020其余生命周期方法：全部直通框架基类

Audit（L154-157）/UnAudit（L164-168，带`[CusTrans]`事务特性）/Submit/UnSubmit/Enable/UnEnable/Import/Export/Post/UnPost/Close/UnClose——每个方法体只有一行`return await _businessBase.XXX(entity);`，部分方法体内甚至留着`// 在这里添加你的代码...`这样的脚手架注释，说明这些动作从生成骨架之后就没有被业务定制过。`CommonQuery`（L282-305）对`QueryAction.Copy`（复制）动作做了特殊处理：复制出来的新记录强制把`fIsDefault`置为`false`，避免复制默认方案时产生第二条默认记录——这是唯一一处围绕"默认唯一性"约束做的额外保护，弥补了如果前端直接调用复制功能可能绕开`Add`里`ExistDefault`校验的风险（复制走的是`CommonQuery`而不是`Add`）。

### 2.3 QMM030_QualityChkItemBusiness.Delete：唯一的自定义业务方法

`QMM030_QualityChkItemBusiness.cs`（L44-56）：

```csharp
bool fExists = _businessBase.OperateServices.Db.SqlQueryable<object>(
    $"SELECT 1 FROM T_QMM_Quality_Scheme_Item a WITH(NOLOCK) WHERE a.fQCKItemID={entity.Mst.fQCKItemID}").Any();
if (fExists)
{
    result.success = false;
    result.msg = "已关联质检方案，不能删除。";
    return result;
}
return await _businessBase.Delete(entity);
```

业务翻译：删除前用原生SQL（不是SqlSugar的Lambda查询构造器）直接查有没有方案明细引用了这个项目ID，有就拦截。**技术风险见第7节**——这条SQL是字符串插值拼接，不是参数化查询。

### 2.4 死代码/未挂载特性核实

- QMM030的`Add`方法上方有注释`//[CusAction(nameof(AddAop))]//新增前后的切面`——**这行特性从一开始就是注释状态**，`AddAop.cs`类本身也是空壳（Before/After都直接`return Task.CompletedTask`），即使挂载了也不会做任何事。属于第十章死代码分类里的③"特性被注释、类文件完好"，但这次连"类文件里的逻辑"都是空的，是这一形态里最轻量的一种。
- QMM020的Add/Update方法**从代码创建时起就没有挂载过**任何`[CusAction]`特性（连注释痕迹都没有），说明这两个方法的Aop扩展点从一开始就是纯脚手架，不是"曾经挂载过后来被注释"。

## 3 转单机制

本组两张单据都是基础资料（主数据），不是流转单据，**不存在转单机制**——没有"选单/下推"这类把本单据数据带到下游单据的动作。它们被引用的方式是"被别的模块查询读取"，不是"主动推送生成下游单据"。真正的跨模块消费路径见第8节。

## 4 审核联动全景

无联动。两张单据的Audit/UnAudit都是框架直通（见2.2），没有审核后触发其它单据生成/回写的代码。

## 5 Controller与DoAction端点表

两个Controller（`QMM020_QualitySchemeController`/`QMM030_QualityChkItemController`）都直接继承`InitController<TDTO>`，没有添加任何自定义Action方法——所有CRUD/生命周期/查询端点都是基类按约定反射生成的标准端点（`Add`/`Update`/`Delete`/`Audit`/`UnAudit`/`Submit`/`UnSubmit`/`Enable`/`UnEnable`/`Import`/`Export`/`Post`/`UnPost`/`Close`/`UnClose`/`CommonQuery`），没有额外的自定义`DoAction`路由。

## 6 二开指南

**扩展点清单**：
- 如果要实现"按物料/供应商自动匹配检验方案"，落地位置应该是在生成产品检验单（QMM010，见下一组）或到货单/完工单联动生成质检单的那段代码里新增按物料查方案的逻辑，**不是**改QMM020/030本身——这两张表当前的字段设计已经支持"一个方案挂多个项目、每个项目有独立标准"，缺的是"物料→方案"这层映射，可以考虑在物料主数据（BDM）上加一个"默认检验方案"字段，或新增一张物料-方案映射表。
- QMM030的`Delete`保护目前只查了`T_QMM_Quality_Scheme_Item`一张表，如果未来出现其它模块直接引用检验项目ID（目前未发现），需要同步补充保护查询。

**开发约束（铁律）**：
- 不要假设改了QMM020/030就能影响实际的来料/生产检验结果——目前这条链路没有打通，改动前先确认下游是否真的消费了这批数据（见第8节的负面验证）。
- 新增方案明细行时必须同时维护`fQCKItemCode`/`fQCKItemName`快照，不能只写`fQCKItemID`然后指望前端/查询自动补全名字——目前的落库结构就是要求这两个字段一起写入。

## 7 技术风险

- **原生SQL字符串插值，非参数化查询**：`QMM030_QualityChkItemBusiness.Delete`里的`$"SELECT 1 FROM T_QMM_Quality_Scheme_Item a WITH(NOLOCK) WHERE a.fQCKItemID={entity.Mst.fQCKItemID}"`是C#字符串插值直接拼进SQL，不是参数化占位符。当前该字段来自实体的`int?`类型，攻击面有限，但这种写法一旦被复制到字符串类型字段的场景会有注入风险，二开时不应模仿这个模式。
- **多语言文本同步无事务保护**：`Add`成功落库主表后再单独调用`UpdateText`同步多语言文本，中间没有事务包裹，理论上存在"主表保存成功、多语言文本同步失败"的不一致窗口。
- **`fIsValid`/`fInvalidDate`字段有定义无校验**：方案的有效期/失效标记只是存储，没有任何生成检验单/设备验收单时校验"方案是否仍在有效期内"的代码，字段存在会给人"系统会自动管控有效期"的错觉。

## 8 跨模块影响点

**唯一确认的正向消费**：`BDM042_ProjectBase.Business/BDM042_ProjectBaseBusiness.cs`（L555-570）在生成设备验收单（QMM040_EARQc）时，查询`fIsUse==true`的方案明细并内连接`fIsDefault==true`的方案头，把结果整批复制为设备验收单的检验项。**这是全仓库范围内唯一引用`QMM020_QualityScheme`/`QMM020_QualitySchemeItems`类型的地方**（已对`Business/PUM`、`Business/PPM`、`Business/BDM`、`Business/SDM`做过全文grep验证）。

**重要的负向验证**：采购到货单（PUM008）审核生成"质检单"（对应`OrderProdQcCommon.AddOrderProdQc`，即质量模块第二组"生产检验单"QMM010）的整段代码里，**完全没有引用QMM020/030**——它判断是否需要检验的依据是另一张独立的物料主数据表`T_Pub_Prod_Quality`的`fQcKindCode`字段（`=="10"`即免检），与本组两张表毫无关系。也就是说，"产品检验单"（菜单"质检单据管理"分组）目前生成时**不会**带出任何本组配置的检验项目/合格标准，靠什么方式确定具体检验内容需要留给质量模块第二组核实，本册不能替它下结论，只如实指出这条链路目前不通。

对应《全局精髓与模块关联册》条目：单据编号/中文名≠实际实现位置、计划层预案被动消费（本组是这条范式的又一变体——不是"预案没被消费"，是"精心设计的两层数据模型，只被一条边缘支线以最简单的方式消费"，具体范式编号待质量链收尾后补充）。

## 附录 实体速查表

**T_QMM_Quality_Scheme**（QMM020主表）：fQcID(PK) / fQcCode / fQcName / fQualityStdID / fValidDate / fInvalidDate / fIsValid / fIsDefault / fRemark / fEnable / fStatusCode / fStatus / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate / fApproverID / fApprover / fAppDate / fEnableID / fEnableNa / fEnableDate

**T_QMM_Quality_Scheme_Item**（QMM020明细）：fQcItemID(PK) / fQcID / fSeqNo / fQCKItemID / fQCKItemCode / fQCKItemName / fAnalysisMethodID / fIsEmphasesChk / fLowerLimit / fLowerLimitID / fLowerLimitQty / fLowerLimitOtherID / fLowerTolerance / fQCBasisID / fQCInstrument / fQCInstrumentID / fQCMethodID / fQCOtherID1 / fQCOtherID2 / fQCUnitCode / fSampStdID / fTargetID / fTargetQty / fTargetOtherID / fTargetValue / fUpperLimit / fUpperLimitID / fUpperLimitQty / fUpperLimitOtherID / fUpperTolerance / fIsUse / fRemark / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate（`*Desc`系列字段均为`IsIgnore`不落库）

**T_QMM_Quality_Scheme_Text**（QMM020多语言）：fLangID(PK) / fQcID(PK) / fQcCode / fQcName / fRemark / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate

**T_QMM_Quality_Check_Item**（QMM030主表）：fQCKItemID(PK) / fQCKItemCode / fQCKItemName / fQCBasisID / fAnalysisMethodID / fQCMethodID / fQCInstrument / fQCInstrumentID / fSampStdID / fQCUnitCode / fIsEmphasesChk / fQCOtherID1 / fQCOtherID2 / fQty / fDefectID / fRemark / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate（`*Desc`/`fSampStdCode`/`fSampStdName`均为`IsIgnore`不落库）
