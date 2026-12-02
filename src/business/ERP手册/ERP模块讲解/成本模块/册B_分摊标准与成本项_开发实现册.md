# 分摊标准与成本项 · 开发实现册

FCM034_COFPAllocStd ｜ FCM035_COHSCostItem ｜ FCM036_COHSCostMst ｜ FCM037_COFPMatCost ｜ FCM047_COFPAllocStdSet ｜ FCM048_COFPClassAllocStd ｜ FCM049_COFPWipAllocStd ｜ FCM052_COFPAllocStdData

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《分摊标准与成本项 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 FCM034分配标准（`Business/FCM/FCM034_COFPAllocStd/FCM034_COFPAllocStd.Model/COFPAllocStd.cs`，表`T_Co_FP_AllocStd_Master`）

| 字段 | 类型 | 落库/IsIgnore |
|------|------|------|
| fAllocStdID | int? | 落库（主键） |
| fAllocStdNo | string? | 落库 |
| fAllocStdName | string? | 落库 |
| fUseRange/fUseRangeDesc | int?/string? | 落库/展示 |
| fAllocStdType/fAllocStdTypeDesc | int?/string? | 落库/展示 |
| fUnitCode | string? | 落库 |
| fIsSystem | bool? | 落库 |
| fCalcExpress | string? | 落库（本表不求值，见册A2.4） |

配套明细文本表`COFPAllocStdText`（多语言）。

### 1.2 FCM035成本项（`ZURU_ERP.Base.BusinessModel/FCM/CoHSCost/COHSCostItem.cs`）

关键字段`fCostMstID`（外键→FCM036`T_Co_HS_Cost_Master`）。配套`COHSCostItemText`多语言表。

### 1.3 FCM036成本要素主档（`Business/FCM/FCM036_COHSCostMst/FCM036_COHSCostMst.Model/COHSCostMst.cs`，表`T_Co_HS_Cost_Master`）

| 字段 | 含义 |
|------|------|
| fCostMstID/fCostMstNo/fCostMstName | 主档标识 |
| fCostItemType/fCostItemTypeDesc | 成本形态 |
| fCostType/fCostTypeDesc | 成本要素属性 |

### 1.4 FCM047分配标准设置（`ZURU_ERP.Base.BusinessModel/FCM/FCM047/COFPAllocStdSet.cs`，表`T_Co_FP_AllocStdSet_Master`）

主表`fAllocClass`/`fAllocClassDesc`；两级明细`COFPAllocStdSet_Item`（发出方，字段`fAllocStdSetItmID`/`fAllocStdSetID`/`fCoGrpID`）与`COFPAllocStdSet_Item_Prod`（接收方，字段`fAllocStdSetPrdID`/`fAllocStdSetItmID`/`fCoGrpID`）——两级明细构成"一发多收"的图边结构。

### 1.5 FCM048/FCM049/FCM052

FCM048（`COFPClassAllocStd.cs`+`COFPClassAllocStd_Item.cs`）、FCM049（`COFPWipAllocStd.cs`+`COFPWipAllocStd_Item.cs`+`COFPWipAllocStd_Item_Exp.cs`）、FCM052（`COFPAllocStdData.cs`+`COFPAllocStdDataItem.cs`）均为主表+明细的标准两层结构，字段以关联ID+分摊比例/取值为主，未见特殊校验逻辑。

### 1.6 FCM037成本子要素与物料对应（`ZURU_ERP.Base.BusinessModel/FCM/COFPMat/COFPMatCost.cs`）

主表+`COFPMatCostItem`明细+`COFPMatCostGrpItem`（成本组关联）+`COFPMatCostText`（多语言）。

## 2 生命周期与源码深读

### 2.1 FCM034的Add/Update/Delete（`FCM034_COFPAllocStdBusiness.cs`L37-101）

```
Add(entity)
  SetMstHandle.Process(entity.Mst)   // 主表字段预处理
  _businessBase.Add(entity)
  成功 → LanguageTableCommon.AddOrUpdate<COFPAllocStd, COFPAllocStdText>()  // 多语言表同步

Delete(entity)
  查询 COFPAllocStdData LEFT JOIN COFPAllocStdDataItem
    WHERE COFPAllocStdDataItem.fAllocStdID == 本记录.fAllocStdID
  若命中 → 拦截，msg="当前分配编制已被{fAllocStdDataNo列表}引用,不允许删除."
  _businessBase.Delete(entity)
  成功 → 级联删除 COFPAllocStdText
```
【伪代码提炼，逐字源码见`FCM034_COFPAllocStdBusiness.cs`L37-101】引用校验的真实SQL逻辑（L82-87）已在上方保留原始JOIN条件，未简化。

### 2.2 分配标准公式解析（`Handle/CalcHandle.cs`）

`GetfCalcExpressTextAsync`（L77-124）：从`fCalcExpress`里用正则`\[(.*?)\]`（L157）抽取`[N]`引用（排除`[A:B]`区间写法），拼SQL查`T_Co_FP_AllocStd_Master`（含多语言表`T_Co_FP_AllocStd_Master_Text`）取名称，逐个替换成`fCalcExpressText`里的可读文本。真实SQL原文（L182-185）：
```sql
SELECT [Key] = CAST(a.fAllocStdID as nvarchar(10)),Value=ISNULL(b.fAllocStdName,a.fAllocStdName)
from T_Co_FP_AllocStd_Master a with(nolock)
LEFT JOIN T_Co_FP_AllocStd_Master_Text b with(nolock) ON a.fAllocStdID = b.fAllocStdID
WHERE a.fAllocStdID IN ({inputWhere})
```
`inputWhere`由`int[]`拼接（L181，`string.Join(",", input)`），入参是int数组不是用户可控字符串，注入风险低，但仍是本组唯一一处字符串拼SQL，记录以保持一致性。

`ValidateExpressionWithDetails`（L19-70）：真实的表达式合法性校验（非法字符、括号平衡`CheckParenthesesBalance`L204-247、结构解析`ParseExpression`L255-339、集合表达式`ValidateSetExpression`L341-395），**全模块grep确认此方法没有任何调用点**——语法校验器写好了但没接入Add/Update流程。

### 2.3 FCM036的"细表不更新"（`FCM036_COHSCostMstBusiness.cs`L29-41、L48-61）

```
Add(entity) / Update(entity)
  entity.lstItem1 = new List<COHSCostItem>()   // 显式清空，无论传入什么明细都不落地
  _businessBase.Add/Update(entity)
  成功 → LanguageTableCommon.AddOrUpdate<COHSCostMst, COHSCostMstText>()
```
【伪代码提炼，逐字源码见`FCM036_COHSCostMstBusiness.cs`L29-61】注释原文"细表不更新"——这是显式设计决策，不是遗漏，成本项（FCM035）必须通过自己的入口单独维护。

### 2.4 FCM047成本中心分摊闭环校验完整调用链（`Actions/AddAop.cs`L35、`UpdateAop.cs`L32、`Actions/AopService.cs`L437-439、`CostCenterAllocationCycleChecker.cs`全文件288行）

```
AddAop.Before / UpdateAop.Before
  context.BeforeResult = aopService.CheckCycleAsync(entity)
    → new CostCenterAllocationCycleChecker(db).CheckAsync(entity)
        1. fAllocClass != 10 → 直接放行（该校验只管非生产成本中心费用分配这一类）
        2. 合并数据库现有明细 + 当前编辑的明细（覆盖已删除行）
        3. 查全公司同核算体系+会计政策+公司、已启用（fEnable=true）、fAllocClass=10的
           其他单据的分摊边（发出方fCoGrpID → 接收方fCoGrpID）
        4. 合并当前单据的边，构建邻接表
        5. 查T_Fi_CoCenter_Group（fStatusCode=20）建父子关系Map，递归构建祖先Map
        6. 对每个起点DFS：
             同环内命中已在栈上的节点 → 记录闭环路径违规
             边指向自己的祖先（下级→上级） → 记录违规（不进一步递归）
        7. 有违规 → 返回success=false，msg=全部违规路径拼接；否则success=true
```
【伪代码提炼，逐字算法见`CostCenterAllocationCycleChecker.cs`L26-183，DFS核心见L187-232】校验范围**跨单据**（不只查自己这一张单据的边，是全公司同维度所有已启用单据的边一起建图），这意味着新增/修改一张分配标准设置单据，可能因为别的单据早已存在的边而被拦截，报错信息里会包含跨单据的完整闭环路径。

## 3 转单机制

本组八张表均为参数配置表，**没有转单/TransOrder机制**——不存在"从上游单据转来"或"转给下游单据"的过滤器，输出方式是被下游运算引擎（ZURU_FPHS）按ID/编号读取消费，不是单据流转。

## 4 审核联动全景

Audit/UnAudit在本组八张表里均为对`_businessBase`的直通调用，**未见任何后置联动**（对照采购/销售链常见的"审核后自动生成下游单据"，本组没有这类机制——纯参数配置，审核只是状态标记，不触发任何下游动作）。Post/UnPost全部是未覆写的框架样板，标注为【启用/停用】表中的"该单据不适用过账"一类。

## 5 Controller与DoAction端点表

| 模块 | 端点/DoAction | 业务含义 |
|------|---------------|----------|
| FCM034 | `DoAction("GetfCalcExpressTextAsync")` | 公式ID→名称文本转换，见2.2 |
| FCM034 | `CommonQuery`（`dto.TableName=="COFPAllocStd"`且Copy操作） | 复制时清空编号、重置`fIsSystem` |
| FCM036 | `CommonQuery`（区分`COHSCostMstItem`/`COHSCostMst`两个表名分支） | 复制时对成本项明细返回空列表、对主档清空编号 |
| FCM047 | `GetCoCenterGroup`（**注**：源码内实际方法名待与UI确认，Controller暴露标准CRUD+`CheckCycleAsync`间接通过Add/Update触发） | 成本中心分组数据获取，配合闭环校验使用 |
| FCM048 | `GetProdGrpItem` | 获取产品组明细，辅助分类分摊标准录入 |
| FCM049 | `GetCoCenterGroup` | 获取成本中心分组，辅助在制品分摊标准录入 |
| FCM052 | 标准CRUD，`Add`内嵌`SetDefaultService.ProcessAsync`+`Update`内嵌`OnlyOneCheckServices.CheckItemAsync` | 见6.1 |

## 6 二开指南

### 6.1 扩展点清单

- FCM052的`OnlyOneCheckServices.CheckItemAsync`（`FCM052_COFPAllocStdDataBusiness.cs`L54-55）在Update成功后才执行"分配标准+成本中心+活动不可重复"校验——**校验在数据已经落库之后才做**，如果校验失败，脏数据已经写入，只是接口返回失败提示，二开时如需真正的写前校验要自行前移。
- `ValidateExpressionWithDetails`（FCM034）是现成可用但未接入的校验器，二开如需补上公式语法校验，直接在`Add`/`Update`里调用即可，不需要重新写解析逻辑。

### 6.2 开发约束（铁律）

- 不要假设FCM036保存会带动FCM035明细同步——这是显式设计，改FCM036不会影响FCM035的独立记录，反之亦然。
- FCM047的闭环校验是跨单据全公司范围的图算法，性能随成本中心数量和分摊边数量增长，二开如涉及批量导入分配标准设置，要意识到每条Add/Update都会重新拉全公司边集合建图，不是本地校验。
- `fCalcExpress`不要在本组代码里尝试求值——真实的公式求值逻辑在`ZURU_FPHS`（下一专册），本组只做ID→名称的展示转换。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 语法校验未接入 | FCM034 `ValidateExpressionWithDetails`无调用点 | 可保存语法错误的分摊公式，风险延后到FPHS引擎解析时才暴露 |
| 分配标准公式无防循环 | FCM034 `fCalcExpress` | 与FCM047的图算法防呆形成对比，A引用B、B引用A的情况本组无拦截 |
| 校验时序滞后 | FCM052 `OnlyOneCheckServices` | Update已落库后才校验唯一性，失败时数据已变更 |
| 唯一SQL字符串拼接实例（低风险） | `CalcHandle.cs`L181 `GetSql` | `int[]`拼接，非用户可控字符串输入，风险等级低，但延续本项目"系统性拼SQL惯例"记录 |

## 8 跨模块影响点

- FCM034的`fCalcExpress`公式最终由**ZURU_FPHS**（实际成本引擎）读取求值，是本组唯一真正的下游消费方；FCM037成本子要素-物料对应关系同样服务于FPHS引擎归集物料成本时的查找。
- FCM047闭环校验涉及的成本中心分组数据来自`T_Fi_CoCenter_Group`（总账/组织架构维度），是跨GLM/基础数据的关联点。
- 本组不产生会计分录，是纯参数层；实际的成本分摊分录发生在FPHS引擎运算并生成凭证时（对照财务链已确认的`GenVoucherByBill`凭证生成机制）。

对应《全局精髓与模块关联册》条目：物理表按业务语义复用、"公式"的多重含义（第四种：跨记录ID引用留给下游引擎求值）、批量/规则组合缺乏防环机制（成本模块收尾后统一编号）。

## 附录 实体速查表

| 模块 | 表名 | 关键字段 |
|------|------|----------|
| FCM034 | T_Co_FP_AllocStd_Master | fAllocStdID/fAllocStdNo/fAllocStdName/fUseRange/fAllocStdType/fUnitCode/fIsSystem/fCalcExpress |
| FCM035 | （COHSCostItem，表名见ZURU_ERP.Base.BusinessModel/FCM/CoHSCost） | fCostMstID（FK→FCM036） |
| FCM036 | T_Co_HS_Cost_Master | fCostMstID/fCostMstNo/fCostMstName/fCostItemType/fCostType |
| FCM037 | （COFPMatCost，ZURU_ERP.Base.BusinessModel/FCM/COFPMat） | 主表+COFPMatCostItem+COFPMatCostGrpItem |
| FCM047 | T_Co_FP_AllocStdSet_Master | fAllocClass/fAllocClassDesc；明细COFPAllocStdSet_Item（fCoGrpID发出方）/COFPAllocStdSet_Item_Prod（fCoGrpID接收方） |
| FCM048 | （COFPClassAllocStd） | 主表+COFPClassAllocStd_Item |
| FCM049 | （COFPWipAllocStd） | 主表+COFPWipAllocStd_Item/_Item_Exp |
| FCM052 | （COFPAllocStdData） | 主表+COFPAllocStdDataItem，被FCM034删除校验引用 |
