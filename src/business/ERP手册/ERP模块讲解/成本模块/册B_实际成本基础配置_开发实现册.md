# 实际成本基础配置 · 开发实现册

FCM033_COFPProdGrp ｜ FCM038_COFPCostExpRel ｜ FCM040_COHSCostExpRel ｜ FCM041_COFPMatCostGrp ｜ FCM042_COFPQuotaFactor ｜ FCM043_COFPSetEnable ｜ FCM044_COFPInitPara ｜ FCM045_COFPInitProdCost ｜ FCM046_COFPInitProdCostAdj

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《实际成本基础配置 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

| 单据 | 真实物理表 | 落库/仅内存 |
|------|-----------|-------------|
| FCM033产品组主表/明细 | `T_Co_FP_Prod_Group`/`T_Co_FP_Prod_Group_Item` | 落库 |
| FCM038/FCM040成本项目匹配方案 | **共表**`COFPCostExpRel`（`ZURU_ERP.Base.BusinessModel.FCM.COFPCostExpRel`命名空间），靠`fApplyFun`（1=FCM038/COFP，0=FCM040/COHS）区分 | 落库 |
| FCM041材料成本组主表/明细/文本 | `COFPMatCost`/`COFPMatCostItem`/`COFPMatCostText`（命名空间`ZURU_ERP.Base.BusinessModel.FCM.COFPMat`） | 落库 |
| FCM042定额因子主表 | `T_Co_FP_QuotaFactor_Master` | 落库（Item/Text明细表结构未在本组代码路径内展开，留白） |
| FCM043启用设置/FCM044初始化参数 | 各自真实表（引用GLM AccountPolicy/InitAccount/Voucher命名空间，表名见附录） | 落库 |
| FCM045期初在产品成本主表/三类明细 | `T_Co_FPInit_ProdCost_Master`/`_Item`/`_Mat`/`_Exp` | 落库 |
| FCM046期初成本调整主表/三类明细 | `ProdCostAdj_Master`/`_Item`/`_Mat`/`_Exp`（模块本地Model声明，未逐一核对真实`[SugarTable]`表名，留白） | 落库 |

**关键发现**：FCM038与FCM040两个独立的C#项目（不同namespace、不同Controller、不同Business类）通过`using ZURU_ERP.Base.BusinessModel.FCM.COFPCostExpRel;`引用**同一个**实体类`COFPCostExpRel`，不是两份声明——这不是"表结构跨项目重复声明"的death-code变体，是刻意共享同一个实体类、靠运行时写入的`fApplyFun`值区分业务归属，比此前几次"同表不同类声明"的模式更直接（连C#类都共用一份）。

## 2 生命周期与源码深读

### 2.1 FCM038/FCM040：fApplyFun分区的Add实现（几乎逐字重复，仅过滤值不同）

`FCM038_COFPCostExpRelBusiness.cs`L33-43：

```
Add(entity)
  fSeqNo = Queryable<COFPCostExpRel>().Where(fApplyFun==1).MaxAsync(fSeqNo) ?? 0
  entity.Mst.fSeqNo = fSeqNo + 1
  _businessBase.Add(entity)
  返回result
```
【伪代码提炼，逐字源码见FCM038_COFPCostExpRelBusiness.cs L33-43】

`FCM040_COHSCostExpRelBusiness.cs`L33-43 结构完全相同，唯一差异是`Where(o => o.fApplyFun == 0)`。

业务翻译：两边新增记录时都要在各自的`fApplyFun`分区内单独排序号，序号池互不干扰——FCM038的第1号和FCM040的第1号是两条不同的物理行，不会冲突也不会互相占用序号。这是"一张表两条序号池"的具体实现方式，不是两张表各自独立自增。

### 2.2 FCM038/FCM040.Update：先Update再校验唯一性

`FCM038_COFPCostExpRelBusiness.cs`L51-62：

```
Update(entity)
  result = _businessBase.Update(entity)
  !result.success → 直接返回result
  checkResult = OnlyOneCheckServices(db).CheckCostItemUnique(entity.Mst, lstItem1, lstItem2, mainID=fCostExpRID)
  返回 checkResult.success ? result : checkResult
```
【伪代码提炼，逐字源码见FCM038_COFPCostExpRelBusiness.cs L51-62】

业务翻译：**顺序是"先落库再校验"，不是"先校验再落库"**——如果唯一性校验失败，数据库里的Update已经执行完毕，只是返回给前端一个失败结果。这意味着唯一性冲突场景下，脚本层面已经产生了脏数据，只是接口响应告诉调用方"这次操作失败"，调用方如果不重新查询很容易误以为数据没有被改动。FCM040同名方法结构一致。

### 2.3 FCM033：分组依据的三段式校验与UnAuditAop

`FCM033_COFPProdGrp.Business.Services.OnlyOneCheckServices.UpdateCheck`（L14-21）用`OperationHelper.ComposeAllMsgAsync`并行执行三个校验（`CheckMainProduct`/`CheckGradeProduct`/`CheckOtherProduct`），把三类产品（主产品/等级产品/其他产品）各自的"启用唯一性"校验结果合并成一条错误消息一次性返回，不是校验到第一个失败就短路——用户能一次看到所有校验问题，不用改一个报一个。`Actions/UnAuditAop.cs`存在但本组未展开其触发条件，因FCM033本身没有标准Audit生命周期入口（Controller为空壳继承，未见Audit相关自定义路由），该切面的实际挂载点留白标注。

### 2.4 FCM045.Delete：级联四表+参数化SQL（正面案例）

`FCM045_COFPInitProdCostBusiness.cs`L63-82：

```
Delete(entity)
  canEditValidService.ProcessAsync(fInitPrdCID, Update) → 失败则拦截，错误消息"当前产品核算已初始化，无法删除！"
  执行原生SQL（@fInitPrdCID参数化）：
    delete from T_Co_FPInit_ProdCost_Master where fInitPrdCID=@fInitPrdCID
    delete from T_Co_FPInit_ProdCost_Item where fInitPrdCID=@fInitPrdCID
    delete from T_Co_FPInit_ProdCost_Mat where fInitPrdCID=@fInitPrdCID
    delete from T_Co_FPInit_ProdCost_Exp where fInitPrdCID=@fInitPrdCID
```
【伪代码提炼，逐字源码见FCM045_COFPInitProdCostBusiness.cs L63-82】

业务翻译：四张表（主表+三类明细）在一次Delete里级联清理，且SQL用`@fInitPrdCID`参数化写法——是本轮成本模块重写里少见的、没有字符串插值拼SQL风险的删除实现，可作为整改其他模块SQL拼接问题时的参照写法。

### 2.5 CanEditValidService：期初锁定的真实判定条件

`FCM045_COFPInitProdCost.Business.Services.CanEditValidService.ProcessAsync`（L13-34）：

```
ProcessAsync(fInitPrdCID, operateEnum)
  cofpInit = Queryable<COFPInitProdCost>().FirstAsync(fInitPrdCID==传入值)
  cofpInit为空 → throw BusinessException("未找到对应的记录")
  sysPara = Queryable<T_Fi_SysPara>().FirstAsync(
              fAcctSystemID==cofpInit.fAcctSystemID
              && fAcctPolicyID==cofpInit.fAcctPolicyID
              && fBukrs==cofpInit.fBukrs
              && fFinTypeCode=="CO" && fKey=="IsEndInitial")
  sysPara?.fValue=="1" → 拦截，消息"当前产品核算已初始化，无法{编辑/删除}！"
  否则 → 放行
```
【伪代码提炼，逐字源码见CanEditValidService.cs L13-34】

业务翻译：锁定判定不是查FCM045主表自己的字段，是查`T_Fi_SysPara`系统参数表里"会计核算体系+核算政策+公司+`CO`类型+`IsEndInitial`键"这组四维定位键对应的参数值——同一张期初成本记录，锁不锁取决于它所属的核算体系当前有没有被标记"已初始化"，不是这条记录自己有没有被审核。

### 2.6 FCM046：物料/费用明细的唯一性校验（不触碰FCM045锁定状态）

`FCM046_COFPInitProdCostAdjBusiness.cs`Add方法内先后调用`ValidateLstItem2MatUIDUnique`（校验物料维度明细按UID不重复）和`ValidateLstItem3ExpCostItemUnique`（校验费用维度明细按费用项目不重复），两者都失败即返回，不进入`_businessBase.Add`。这两个校验方法只作用于FCM046自己新增的调整记录，不会读取或改动FCM045主表的`IsEndInitial`状态——调整记录是独立新增的一条数据，不是对期初记录的原地修改。

### 2.7 "新增前后的切面"被注释：FCM043/044/045三处一致

三个模块的`Add`方法上方均有：

```csharp
//[CusAction(nameof(AddAop))]//新增前后的切面
```

且对应`Actions\AddAop.cs`文件在FCM043/044目录下确实存在（未被使用），FCM045目录下本身就没有Actions文件夹。这是代码生成器（类头注释"ZURU DEVP 于 2026-0X-XX ... 产生"）留下的默认样板特性声明，从生成时起就没有被启用过，区别于本轮已确认的"AOP特性主动注释掉+逻辑内联复制"死代码形态（那种是曾经生效后被停用）——这里是"从未生效过的默认脚手架"，讲解/排查死代码时不能用同一套结论套用。

## 3 转单机制

本组九张单据均为配置/基础数据表，不存在上下游转单过滤器（TransOrder），不适用本章节。FCM045/046之间是"原始记录+独立调整记录"关系，不是转单关系（FCM046不引用FCM045做转单查询，是新增操作，见2.6）。

## 4 审核联动全景

本组仅FCM038/FCM040两张表有标准Audit/UnAudit动作，但Business层对应方法是对`_businessBase.Audit/UnAudit`的直通调用（无额外联动代码），审核/反审核不触发任何下游模块动作。其余七张表无Audit生命周期。

## 5 Controller与DoAction端点表

九个Controller全部是空壳，直接继承框架基类`InitController<对应DTO>`，无自定义`action`路由方法：

```csharp
[Route("api/ERP/[controller]/[action]")]
public class FCM033_COFPProdGrpController : InitController<FCM033_COFPProdGrpDTO> { }
```

标准CRUD端点（Add/Update/Delete/Audit/UnAudit/CommonQuery等）由框架按方法名反射路由到对应Business类的同名public方法，Confirm、PriceBatchModify这类自定义方法（本组主要是Business类内部的Update/Add包装逻辑，未见类似FCM003系列的独立Confirm方法）同样通过这套反射机制暴露，不需要在Controller里单独声明。

## 6 二开指南

**扩展点**：
- 新增成本项目匹配方案的应用场景时，优先复用`COFPCostExpRel`表+新的`fApplyFun`取值，而不是新建一张结构相同的表——但必须在新场景的Business层严格过滤新的`fApplyFun`值，否则会读到FCM038/040已有的数据。
- FCM046的调整明细唯一性校验（`ValidateLstItem2MatUIDUnique`/`ValidateLstItem3ExpCostItemUnique`）如需扩展新的明细维度，应遵循同一模式单独增加一个校验方法，不要合并进现有两个方法里增加分支判断。

**开发约束（铁律）**：
- FCM045/046任何新增的Delete/Update动作，必须先过`CanEditValidService`同类的锁定检查，不能因为"是新功能"绕过`IsEndInitial`判断。
- 参照FCM045.Delete的参数化SQL写法，本模块内新增原生SQL严禁字符串插值拼接标识符/条件值。

## 7 技术风险

- **先Update后校验唯一性**（FCM038/040，见2.2）：唯一性冲突时数据库已落库，只是接口报错，调用方需自行重新查询确认真实状态，不能只信任返回值。
- **默认脚手架特性未启用**（FCM043/044/045，见2.7）：如果未来需要在Add前后挂业务校验，需要先确认对应Actions文件是否存在、是否需要新建，不能假设注释掉的特性行随时能取消注释就用。
- 本组未发现新的字符串插值拼SQL实例（FCM045.Delete是参数化正面案例），是本轮成本模块重写中少见的"未新增风险"的一组。

## 8 跨模块影响点

- FCM038/040的`fApplyFun`分区机制被后续实际成本运算引擎（成本模块后续组）和已完成的存货核算业务单据（FCM026/027/028/030通过`HSPriceHelper`取价）分别消费的具体路径，本组代码范围内未见直接调用点，留白，指向后续组核实。
- FCM045期初在产品成本是后续实际成本核算引擎按月滚算的历史起点余额，一旦封账（`IsEndInitial=1`），后续任何科目对不上都只能靠FCM046调整，不能改期初原始记录——这条约束会影响后续引擎组"如何处理期初余额异常"的设计假设。
- FCM033产品组明细挂载的具体产品清单，会决定后续实际成本运算按什么分组归集，是运算引擎的输入候选之一（具体消费方式未在本组代码范围内确认）。

对应《全局精髓与模块关联册》条目：物理表按业务语义复用（fApplyFun分区）、死代码形态补充（默认脚手架未启用）。

## 附录 实体速查表

| 表名 | 归属单据 | 关键字段 |
|------|----------|----------|
| T_Co_FP_Prod_Group | FCM033主表 | fProdGrpID/fProdGrpNo/fProdGrpName/fAcctSystemID/fBukrs/fProdGrpBy/fEnable/fStatusCode |
| T_Co_FP_Prod_Group_Item | FCM033明细 | fProdGrpItemID/fProdGrpID/fSeqNo |
| COFPCostExpRel | FCM038/040共表 | fCostExpRID/fApplyFun/fSeqNo |
| COFPMatCost/Item/Text | FCM041主表/明细/多语言 | 命名空间`ZURU_ERP.Base.BusinessModel.FCM.COFPMat` |
| T_Co_FP_QuotaFactor_Master | FCM042主表 | fQuotaID/fQuotaNo/fQuotaName/fUnitCode |
| T_Co_FPInit_ProdCost_Master/Item/Mat/Exp | FCM045主表+三类明细 | fInitPrdCID/fAcctSystemID/fYearPeriod（IsIgnore） |
| ProdCostAdj_Master/Item/Mat/Exp | FCM046主表+三类明细 | 结构对称FCM045，独立调整记录 |
