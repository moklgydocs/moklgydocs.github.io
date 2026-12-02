# 资产折旧 · 开发实现册

AAM097_DeprAccrual ｜ AAM007_DeprPolicy

![财务模块功能菜单](../../ERP模块菜单图片/财务模块%28上%29.png)

![财务模块业务流程图](../../流程图/财务模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《资产折旧 · 业务与设计册》与《全局精髓与模块关联册》。

> 财务链v4.0重写至此收尾。

## 1 数据实体与表结构

### 1.1 折旧计提主表 `AAM097_DeprAccrualMst`（表`T_FA_DeprGather`）

路径：`ZURU_ERP.Base.BusinessModel/AAM/DeprAccrual/AAM097_DeprAccrualMst.cs`。类注释原文写"模拟折旧计提主表"（**"模拟"二字是历史命名遗留，实际支持完整Add→Audit→Post→凭证生命周期，不是纯预览**，讲解/二开时不要被字面意思误导）。

关键字段：`fDeprGatherID`主键、`fBukrs`公司、`fInitYear/fInitPeriod/fInitMonth`归属期间、`fTotalfMonthDepr`月折旧额合计、`fTotalfPeriodWorkLoad`月工作量合计（工作量法预留）、`fVoucherItemID`/`fBVoucherID`总账/业务凭证ID、标准生命周期字段（`fStatusCode`/`fPostCode`/`fCloseCode`/`fCommitCode`）。落库字段与IsIgnore区分：`fBukName`公司名称标`[SugarColumn(IsIgnore = true)]`不落库，联查取值。

### 1.2 折旧计提明细 `AAM097_DeprAccrual_Items`

字段快照卡片当时的折旧要素：`fOrgVal`原值、`fResidualvalue`残值、`fResidualRate`残值率、`fLifePeriods`折旧期数、`fLifeYear`折旧年限、`fDecliningFactor`递减系数（双倍余额递减法用）、`fMonthDepr`本期折旧额、`fDeprRate`折旧率、`fAccumDepr`累计折旧、`fNetBookValue`净值、`fRemainYear`剩余年限、`fVoucherItemID`凭证行ID。

### 1.3 折旧政策 `AAM007_DeprPolicy`（`DeprPolicy`/`DeprPolicyText`，表在`ZURU_ERP.Base.BusinessCommon/AAM/AAM007/DeprPolicy.cs`）

纯策略分组码，配多语言文本表`DeprPolicyText`。

### 1.4 折旧方法明细 `AAM003_AssetDeprMethod_Item`（真正的公式载体）

路径：`ZURU_ERP.Base.BusinessModel/AAM/AssetDeprMethod/AAM003_AssetDeprMethod_Item.cs`。核心字段：`fFormulaName`（要写回卡片哪个属性，如`fMonthDepr`）、`fFormulaContent`（公式文本）、`fFormulaActive`（区分`fIsModifyDeprFac`手工调整因子场景是否启用）、`fIsLastTwoYear`（是否"最后两年"专用公式）。

**命名混淆提醒**：仓库里还有一个不带"Asset"的兄弟目录`Business/AAM/AAM003_DeprMethod/`（自己的`DeprMethod.cs`/`DeprMethod_Item.cs`模型），与`AAM003_AssetDeprMethod_Item`是不同的类声明。`FACardCommon.cs`明确`using AAM003_AssetDeprMethod;`并直接操作`AAM003_AssetDeprMethod_Item`，这是折旧计算实际读取的真身；`AAM003_DeprMethod`大概率是该数据的CRUD维护前端模块（命名去掉"Asset"是否指向同一张物理表，本组未逐字核对两者`[SugarTable]`特征，留白，不编造映射关系）。**方法论提醒**：这是本知识库已多次记录的"表结构/模块名跨项目重复声明"模式的又一实例，判断哪个是运算实际读取的真身，要看调用方`using`的是哪个命名空间，不能只看模块编号是否相同。

## 2 生命周期与源码深读

### 2.1 Add（`AAM097_DeprAccrualBusiness.cs` L59-95）

```
Add(entity)
  设置币别汇率(SetCurrAndRate)
  删除当前期间未过账的旧计提单(DeleteDeprBill)      ← 防止同期间重复计提残留
  锁定涉及的资产卡片(TryLockCardAsync)，失败则中止
  _businessBase.Add(entity)
  更新累计折旧日志表(UpdateLogDepView)
  删除+新增折旧检查表记录(DropFACheck/AddFACheck)
```
【伪代码提炼，逐字源码见L59-95】——机械的DTO落库部分省略，保留业务顺序。

### 2.2 Audit（L179-199）

审核本身直通`_businessBase.Audit`，随后读系统参数`DeprGatherAutoPostAfterApprove`：值为`"2"`或`"3"`时都调用`Post(entity)`（L189-196，两个分支执行的代码完全一样，只是字面上分了两个if，语义上没有区别——**这是本组唯一一处"看起来两个分支实际一个行为"的小冗余，不是bug，只是没合并写**）。

### 2.3 Post（L287-326，凭证生成落地点）

```
Post(entity)
  CheckPostDate(fBukrs, fInitYear, fInitMonth)         ← 不在过账期间则拦截
  _businessBase.Post(entity)
  UpdateFACard(entity, oper=1)                          ← 把折旧结果累加进AAM009卡片
  DeleteFACheck(entity)
  若 CheckEnableGL(fBukrs) 成功：
      GenVoucherByBill({fFormCode, fDocIDs=fDeprGatherID})
      ← 与GLM013/GLM040已确认的机制完全一致，
        真实取数/组分录逻辑在存储过程内，C#不可见
```

### 2.4 UnAudit（L206-220）与 UnPost（L333-388）——两道基于凭证的硬拦截

`UnAudit`：查明细`fVoucherItemID`任一不为null，`throw new Exception("已生成凭证不可反审核，累计折旧数据")`——**这是真实抛异常的硬拦截，不是权限位**。

`UnPost`：①先查`FAVoucherCommon.HasGenerateVoucherAsync`②查明细`fVoucherItemID`是否有值，拦截"本单据已生成凭证，请删除凭证后再执行本操作"③查`fCDate`比当前记录更晚的其他计提单是否存在，拦截"存在大于当前时间计提记录，请删除计提记录后再执行反过账操作"——**三重时序+凭证双重校验**，是本知识库目前记录的反过账闸门里最严格的一例。

### 2.5 折旧公式求值核心：`FACardCommon.CalcAssetDeprAsync`/`CalcAssetDeprBatchAsync`（`ZURU_ERP.Base.BusinessCommon/AAM/FACardCommon.cs` L42-171）与 `CalculateFormula`（L221起）

```
CalcAssetDeprAsync(卡片)
  取该卡片折旧方法下、匹配fIsModifyDeprFac开关的方法明细行
  按fFormulaName分组
  对每组：
    若卡片fRemainYear<=2 且存在fIsLastTwoYear=true的公式 → 用它
    否则用fIsLastTwoYear=false的公式
    calcResult = CalculateFormula(公式文本, 卡片)
    反射把calcResult写回卡片同名属性(fFormulaName)
  fDeprRate按精度四舍五入；fMonthDepr按本位币精度四舍五入
  若有折旧起始日+年限>0：算出折旧结束日
```

`CalculateFormula`（L221-约260）：把公式文本转小写，用反射遍历卡片所有public属性，只对"公式里真的出现这个属性名"的字段做字符串替换（数值/整型都转成`0.0000000000`格式的十进制字符串），替换完成后用`new DataTable().Compute(replacedFormula, "")`求值，最后`Convert.ToDecimal`返回。**这是`System.Data.DataTable.Compute`——.NET自带的表达式求值器，不是自研解析器**，支持的运算符受该API限制（四则运算、括号、部分函数），配置公式时不能假设支持任意复杂语法。

【伪代码提炼，逐字源码见FACardCommon.cs L221-260】

## 3 转单机制

本组两张单据都不是转单产物：折旧计提单的数据来源是`GetDeprAccrualCard`直接查询待计提资产卡片列表（DoAction，不是TransOrder过滤器套路），不涉及本知识库已讲过的转单三件套（TransOrder过滤器+字段映射+业务翻译）。折旧政策也没有转单，是纯配置维护。

## 4 审核联动全景

| 动作 | 联动 | 启停状态 |
|------|------|----------|
| Audit | 系统参数`DeprGatherAutoPostAfterApprove`=2/3时自动调Post | 活跃 |
| Post | 更新卡片累计折旧/净值（`UpdateFACard`），条件性生成凭证 | 活跃 |
| UnPost | 反向更新卡片（`UpdateFACard(entity,-1)`），参数=2/3时自动UnAudit | 活跃 |
| UnAudit | 凭证行存在则硬拦截 | 活跃（真实硬拦截） |

## 5 Controller与DoAction端点表

| 端点 | 方法 | 用途 |
|------|------|------|
| Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Post/UnPost/Close/UnClose | 标准CRUD+生命周期 | 见上 |
| CommonQuery | 通用查询 | — |
| DoAction("GetDeprAccrualCard") | `GetDeprAccrualCard` | 拉取本期需计提卡片列表 |
| DoAction("DeprAccrual") | `DeprAccrual` | 试算本期折旧（`CheckDoneDepr`+`GenDeprAccrualAsync`，不落库，供界面预览） |
| DoAction("DeprAccrualSingle") | `DeprAccrualSingle` | 单卡片计提 |
| DoAction("DeprAccrualBatch") | `DeprAccrualBatch` | 多组织批量计提（同步） |
| DoAction("AsyncDeprAccrual"/"AsyncDeprAccrualMultiOrg") | 事件总线`DeprAccrualEvent` | 异步计提，事件总线未启用时直接返回"事件总线未启用,无法进行异步计提"提示（状态码200201，`success=true`——**注意这是"失败但success标true"的一处返回值语义不一致，二开时不能只判断`success`字段**） |

## 6 二开指南

- 新增折旧方法：只需在`AAM003_AssetDeprMethod_Item`插入新的`fFormulaContent`公式行，配好`fFormulaName`目标字段与`fIsLastTwoYear`分支，不需要改`FACardCommon.cs`代码。
- **铁律**：`CalculateFormula`按属性名做字符串替换，新增折旧方法用到的字段名如果与卡片其它属性名有包含关系（如"fVal"和"fOrgVal"），要检查替换顺序不会互相污染——当前实现对每个属性单独做`Contains`判断后整体替换，理论上存在短属性名先替换污染长属性名子串的风险，新增字段时要注意命名不要互为子串。
- 异步计提依赖事件总线，本地/未启用消息队列的环境下`AsyncDeprAccrual`系列端点会静默降级为"未启用"提示，不会报错也不会真正计提，调试时不要误以为计提失败。

## 7 技术风险

- `AAM097_DeprAccrualMst`类注释"模拟折旧计提主表"与其真实的完整过账+凭证能力不符，是历史命名未同步更新的痕迹，不影响功能但容易误导新人。
- `AsyncDeprAccrualMultiOrg`在事件总线未启用时返回`success=true`但业务上并未执行计提，调用方若只判断`success`会误以为已成功。
- `CalculateFormula`的属性名字符串替换存在潜在的子串污染风险（见二开指南），当前折旧方法的公式集里未触发是因为字段命名恰好没有互为子串，不代表设计上有防护。

## 8 跨模块影响点

- 过账生成凭证复用第一组"凭证与结账"已确认的`VoucherService.GenVoucherByBill`机制，真实取数在存储过程内，与GLM013/GLM040共享同一条基础设施。
- `UpdateFACard`会写回AAM009资产卡片的累计折旧/净值字段——与"资产卡片与资产变动"册里确认的"AAM009自身Card*端点"和"AAM010/012的`UpdateFACard`"是两套并行维护路径不同，本组的`DeprAccrualCommon.UpdateFACard`是**第三处**直接改卡片字段的入口，同属那类"多入口维护同一张卡片表"风险，二开时改卡片相关逻辑要同时排查这三处。
- **澄清一处此前可能的误判**：AAM009的`CardDeprt.cs`名字看起来像"卡片折旧"，实际是"卡片使用部门（Department）与使用比例"维护，与本组折旧计提机制**完全无关**，只是缩写"Deprt"（Department）与"Depr"（Depreciation）撞车。本知识库此前多次发现"同名≠同逻辑"的陷阱，这次是反过来的教训：**名字像也不代表有关系，必须读方法体确认，不能只凭前缀猜**。

## 附录 实体速查表

| 类 | 表 | 说明 |
|---|---|---|
| AAM097_DeprAccrualMst | T_FA_DeprGather | 折旧计提主表 |
| AAM097_DeprAccrual_Items | （明细，随主表） | 折旧计提明细，快照卡片折旧要素 |
| AAM003_AssetDeprMethod_Item | （折旧方法明细） | 真正的公式载体，`fFormulaContent`/`fFormulaName`/`fIsLastTwoYear` |
| DeprPolicy/DeprPolicyText | （折旧政策+多语言） | 策略分组码 |
| T_FA_Check | （折旧检查表） | `fIsAffectDepr`标记跨单据的软提醒机制 |
