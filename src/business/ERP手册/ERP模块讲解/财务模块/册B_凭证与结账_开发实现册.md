# 凭证与结账 · 开发实现册

GLM013_Voucher ｜ GLM015_VchTpl ｜ GLM042_GLCloseAcct ｜ GLM040_CarryOverProfit

![财务模块功能菜单（上）](../../ERP模块菜单图片/财务模块%28上%29.png)

![财务模块业务流程图](../../流程图/财务模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《凭证与结账 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 GLM013凭证主表 `T_Fi_Voucher`（实体类`Voucher`）

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fVoucherID | 主键 | 落库 |
| fVoucherNo | 凭证号 | 落库 |
| fDate/fYear/fPeriod/fYearPeriod | 凭证日期/会计年度/期间/年期 | 落库 |
| fAcctBookID/fAcctBookNo/fAcctBookName | 账簿三件套 | 落库，Name/No为查询时带出的展示字段 |
| fVhGrpID/fVhGrpNo/fVhGrpSeqNo/fVhGrpName | 凭证字四件套 | 落库，SeqNo是分组自增序号 |
| fCurrCode/fCurrName | 本币 | 落库 |
| fBukrs/fBukName | 公司 | 落库 |
| fVchSrc/fVchSrcDesc | 凭证来源（1手工/其他机制） | 落库 |
| fFormCode/fSrcBillType | 来源表单代码/来源业务类型 | 落库，机制凭证的追溯依据 |
| fSettleID/fSettleDocNo | 结算方式/结算号 | 落库 |
| fIsCashier/fCashierID/fCashier/fCashiDate | 出纳复核标记与信息 | 落库 |
| fIsInValid/fInValidID/fInValider/fInValidDate | 作废标记与信息 | 落库 |
| fDebitTotalAmt/fCreditTotalAmt/fDebitSndTotalAmt/fCreditSndTotalAmt | 借贷合计（本币/第二本币） | 校验通过后回写，不是用户填写 |
| fPostCode | 过账状态（0未/30已） | 落库 |
| fStatusCode | 审核状态（0录入/20已审核） | 落库 |

### 1.2 GLM013凭证明细 `T_Fi_Voucher_Item`（实体类`Voucher_Item`）

关键字段：`fVoucherItemID`（主键）、`fSeqNo`（行号，Add时按顺序赋值）、`fAccID`/`fAccNo`（科目）、`fExplanation`（摘要）、`fTrCurrCode`/`fCurrRate`/`fSndCurrRate`（币别汇率三件套）、`fDebitAmt`/`fCreditAmt`（本币借贷）、`fDebitTrAmt`/`fCreditTrAmt`（原币借贷）、`fDebitSndAmt`/`fCreditSndAmt`（第二本币借贷）、`fAmt`/`fTrAmt`/`fSndAmt`（取借或贷非零值后的统一金额字段，`CheckAmount`里按`fDebitAmt.Value!=0`分支赋值，L386-397）、`fIsAssist`/`fAssistDesc`（核算项目）、`fIsBank`/`fIsCash`/`fIsCashFlow`/`fCashFlowID`（银行现金相关，由`CheckMust`从科目主数据回填，不是用户直接填）、`fIsQty`/`fQty`/`fPrice`/`fBaseQty`（数量金额科目专用）。

配套表：`Voucher_Assist`（核算项目明细，`fAssKindID`/`fAssCode`/`fAssName`）、`Voucher_CashFlow`（现金流量项目明细）、`Voucher_Item_Profit`/`Voucher_Assist_Profit`（过账时生成的利润中心细表，仅Post时写入、UnPost时删除）。

### 1.3 GLM015凭证模板主表 `T_Fi_VchTpl`（实体类`VchTpl`）

关键字段：`fVchTplNo`/`fVchTplName`（模板编号名称）、`fAcctBookID`（适用账簿）、`fFormCode`/`fVchTplFormCode`/`fVchTplFilterCode`（模板对应的业务表单）、`fAcctTableID`（凭证结构方案关联）、`fVhGrpFilterSql`/`fVhGrpFilterDesc`/`fVhGrpFilterForm`（凭证字选取的过滤条件，`fVhGrpFilterSql`由`FormulaHandle`把`fVhGrpFilterForm`这段UI条件JSON编译成真实SQL）、`fIsBackData`（是否回填数据）、`fIsDefault`/`fIsSystem`（默认/系统内置模板）、`fStatusCode`/`fEnable`（审核/启用状态）。

明细层：`VhTplGroup`（凭证行分组，`fBillFilterSql`/`fBillFilterForm`——业务单据筛选条件，由`FormulaHandle.ProcesslstItem1fBillFilterSql`编译）、`VhTplItem`（凭证行，`fScopeFilterSql`/`fScopeFilterDesc`——行内取数范围）、`VchTplItemAcc`（科目映射行，`fAccFilerSql`/`fAccFilterDesc`——科目匹配条件）。

**术语澄清**：本模块的"公式"（`FormulaHandle`）不是数值运算公式，是把用户在前端拼的过滤条件（字段/比较符/值/括号/逻辑连接词，`VoucherCondition`结构）编译成一段真实可执行的SQL WHERE子句（`FormFilterHelper.GetAdvFilter`）。这套"公式"控制的是"筛选哪些业务数据"，不是"怎么计算金额"——金额计算发生在下游存储过程或调用方C#代码里，这一点和计划模块PPM015的"公式仅做文字预览"是完全不同的另一种"公式"含义，不能类推。

### 1.4 GLM042期间结账主表 `T_Fi_GLCloseAcct`（实体类`GLCloseAcct`）

关键字段：`fAcctBookID`/`fAcctBookNo`/`fAcctBookName`（账簿三件套）、`fBookType`/`fBookTypeDesc`（账簿类型）、`fStartYearPeriod`（启用期间）、`fCurYear`/`fCurPeriod`/`fCurYearPeriod`（当前期间三件套，结账后这三个字段会被推进到下一期）、`fCheckResults`（结账检查是否通过的汇总标记）。明细`GLCloseAcctItem`记录逐项检查结果。

### 1.5 GLM040结转损益主表 `T_Fi_CarryOverProfit`（实体类`GLM040_CarryOverProfit`）

关键字段：`fStep`（向导当前步骤，`DoAction("ValidCurrentStep")`每次调用会推进）、`fAcctBookID`/`fYear`/`fPeriod`（结转所属账簿期间）、`fVhGrpID`（生成凭证用的凭证字）、`fCarryOverType`/`fCarryOverTypeDesc`（结转类型）、`fCarryOverMode`/`fCarryOverModeDesc`（结转方式）、`fCarryOverDC`（结转方向标记，传给`CreateItems`决定借贷方向）、`fVoucherResult`/`fVoucherNo`（生成结果与凭证号回写）、`fGLProfitID`（利润中心关联）。

## 2 生命周期与源码深读

### 2.1 GLM013.Add——新增即触发校验管道

```
文件：GLM013_Voucher.Business/GLM013_VoucherBusiness.cs L156-226
挂载：[CusAction(nameof(AddAop))]
```

`AddAop.Before`（`Actions/AddAop.cs`L14-52）先算`fVhGrpSeqNo`（按账簿+公司+年度+期间+凭证字取`MaxAsync`+1，L24-32），再给明细行编`fSeqNo`（L42-46），最后调用`CommonService.ValidateAddOrUpdateAsync`（L48-49）——这一步才是真正的校验入口。

`ValidateAddOrUpdateAsync`（`CommonService.cs`L31-49）组装成一条**真实生效的责任链**（`ValidationPipeline<T>`，`Actions/ValidationPipeline.cs`）：

```
【伪代码提炼，逐字源码见CommonService.cs L38-49】
pipeline = new ValidationPipeline()
  .Add(CheckMust)        // 必填项+账簿状态+核算项目完整性
  .Add(CheckPeriod)      // 期间是否可记账（对照T_Sys_Period_Status）
  .Add(CheckVoucherGroup)// 凭证字借贷限制
  .Add(CheckAmount)      // 汇率换算+借贷不能同时为0/同时非0
  .Add(CheckBalance)     // 借贷合计相等
  .Add(CheckBank)        // 银行现金科目的现金流量项目+结算方式
  .Add(CheckQty)         // 数量*单价=金额
  .Add(CheckAssist)      // 核算项目格式
return pipeline.ExecuteAsync(entity)
```

Audit走的是同一个`ValidationPipeline`类but去掉`CheckAmount`这一步（`ValidateAuditAsync`，L54-70）——**审核时不重新做汇率换算，只复核其余七项**，这是刻意设计（新增时已经算过一次，审核不应该改变已经落库的金额）。

`Add`方法体本身（L157-226）在管道通过（挂在`Before`钩子）之后，还要做：币别抬头统一处理（`IsHeaderCurrency=1`时强制整单一个币别，L163-173）→`_businessBase.Add`落库主表明细→`UpdateCashFlow`更新现金流量表（L194，独立方法L234-348）→`UpdateVoucherAssists`更新核算项目表（L200，独立方法L481-639）→`BlanceService.UpdateBalance_Z`更新科目核算项目余额表（L218-219）。

### 2.2 GLM013.Post——过账前四道闸门+利润中心细表生成

```
文件：同上 L858-1008
挂载：[CusAction(nameof(PostAop))]
```

```
【伪代码提炼，逐字源码见L861-916】
Post(entity):
  历史数据.状态 != 已审核(20) → 拦截"未审核!"
  历史数据.过账状态 == 30 → 拦截"已过账!"
  账簿未结束初始化 / 未审核 / 未启用 → 各自拦截
  凭证期间 != 账簿当前期间 → 拦截"上一期未结账不能过账"
  系统参数IsMustCashier=1 且 未出纳复核 → 拦截"过账前必须出纳复核!"
  → BlanceService.UpdateBalance(...) 真正更新余额表（L925）
  → 逐行生成Voucher_Item_Profit利润中心细表（L936-1002）
  → _businessBase.Post(entity)
```

反过账（`UnPost`，L1020-1073）额外多一道闸门：系统参数`VoucherAllowUnPost`必须为真，否则整体拦截"禁止反过账!(控制参数:VoucherAllowUnPost)"（L1028-1033）——这是唯一一个用系统参数当"总开关"直接挡掉整个动作的地方，比其他闸门更激进。

### 2.3 GLM013.Delete——机制凭证的反向解耦

```
文件：同上 L690-769
```

删除时如果这张凭证不是手工凭证的直接产物（`fVchSrc != 1`，L722），要额外做两件事：①把关联的业务凭证（`T_Fi_BasVoucher_Master`）标记`fIsBuildGLVch=false`、`fVoucherID=0`（L733-736），解除业务凭证与总账凭证的绑定；②这一步用了字符串插值拼SQL（L725-730）：

```csharp
string sql = $@"
UPDATE dbo.T_Fi_BasVoucher_Assist SET fVoucherID=0
FROM dbo.T_Fi_BasVoucher_Assist ba 
INNER JOIN dbo.T_Fi_BasVoucher_Item bi ON ba.fBVoucherItemID = bi.fBVoucherItemID
INNER JOIN T_Fi_BasVoucher_Master bm ON bi.fBVoucherID=bm.fBVoucherID
WHERE bm.fIsBuildGLVch=1 AND bm.fVoucherID={historyEntity.Mst.fVoucherID}";
```

`fVoucherID`是`long`类型主键，理论上不能注入字符串，风险等级低于此前质量/计划模块发现的字符串型SQL拼接，但仍属于同一类"未用参数化查询"的编码惯例，建议一并纳入排查范围。

### 2.4 GLM042.EndOfPeriodClose——事务保护下的期间推进

```
文件：GLM042_GLCloseAcct.Business/Handle/EndOfPeriodCloseHandle.cs L35-104
```

```
【伪代码提炼，逐字源码见L35-103】
Process(req):
  过滤出勾选的账簿(checked==true)
  校验所有检查项都已通过（CheckItemResult）→ 否则拦截
  校验页面期间与数据库期间一致（ValidateBooksPeriodAsync）
  BeginTran
    对每个账簿计算下一期(年,期)
    InsertBlanceAsync/InsertBlanceQAsync/InsertBlancePAsync  ← 用当期期末余额生成下一期期初余额
    UpdateAccountBookAsync   ← 推进账簿的fCurYear/fCurPeriod指针
    UpdatePeriodStatusAsync  ← 当期T_Sys_Period_Status置为已结账(99)
    UpdateSysParaAsync
  CommitTran（异常则RollbackTran）
```

这是本轮重写里少见的、**完整事务包裹**的多表批量更新（对照库存链INV003调拨"插入执行单无显式事务包裹"的技术风险，这里是正面案例）。检查动作（`EndOfPeriodCheckHandle.Process`，L23-48）本身很薄，直接把账簿ID列表传给存储过程`Sp_FI_EndOfPeriodCheckMultiple`（表值参数`LedgerIDList`），检查逐项规则在存储过程内部，C#侧不可见。

### 2.5 GLM040.GenerateVoucherObjAsync——C#里完整可见的凭证组装

```
文件：GLM040_CarryOverProfit.Business/GenerateVoucherObj.cs L146-340（概要）
```

这是本组四个部分里唯一一处"凭证怎么算出来的"在C#里完全可读的例子（对照GLM015+VoucherService路径把计算藏进存储过程）：

```
【伪代码提炼，逐字源码见L61-340】
GetLedgerAccountAsync: 按VoucherAccTypeEnum查出本年利润科目/利润分配科目/以前年度损益调整科目
GenerateVoucherObjAsync(entity):
  查账簿本期期末余额（T_Fi_GL_Balance）
  科目按大类分组：IncomeAccClass={601,604,606}（收入类）、FeeAccClass={602,603,605,607}（费用类）
  对每类科目：CreateItemByBalance逐条构造分录行（方向由fCarryOverDC决定）
  CreateCurYearProfitItem汇总生成"本年利润"科目的对冲行
  CreateMaster组装凭证主表（账簿/期间/凭证字/日期）
  调用 GLM013Common.GenerateVoucher(voucherDTOs) ← 落到2.1节讲过的Add+Audit循环
```

`DoAction("ValidCurrentStep")`（`GLM040_CarryOverProfitBusiness.cs`L210-224）是外部触发入口，多步骤向导每推进一步都会调用一次，走到最后一步（L506附近）才真正调`GenerateVoucherObjAsync`。

## 3 转单机制（凭证生成的两条路径）

### 3.1 路径一：模板批量匹配（`VoucherService.GenVoucherByVchTpl`）

```
文件：ZURU_ERP.Base.BusinessCommon\GLM\VoucherService.cs L30-169
```

```
【伪代码提炼，逐字源码见L30-161】
GenVoucherByVchTpl(request):
  校验每个账簿的目标期间不能早于当前期间
  把"选中的账簿范围"与"选中的业务单据范围"分别插入参数表
    VchRstParaSelBook / VchRstParaSelBill（L109-110，用同一个guid串起来当fParaID）
  调用存储过程 SP_FI_GenVoucher_ByVchTpl（L128，传参数@paraID/@UserCode/@UserName/@NeedTran）
  ← 模板匹配、业务数据筛选、金额汇总、借贷分录拼装全部在存储过程内部完成，C#不可见（明确知识边界）
  存储过程返回fOK=false则失败，否则调用UpdateBalanceAssistZ更新余额表
```

**知识边界说明**：`SP_FI_GenVoucher_ByVchTpl`这个存储过程本身不在C#代码库里（是数据库对象），本册未越权猜测其内部实现，只记录调用契约（输入：账簿范围+业务单据范围+期间；输出：生成的凭证号列表+成功/失败标记）。

### 3.2 路径二：业务单据直接生成（`VoucherService.GenVoucherByBill`）

```
文件：同上 L421-503
```

比路径一更"轻"，直接传"表单代码+业务单据ID列表"，调用另一个存储过程`SP_FI_GenVoucher_ByBill`（L452）。这是各业务模块（暂估应付、结算、发票等）审核后最可能调用的路径——只给"这几张单据"生成凭证，不需要像路径一那样先配置账簿/单据范围的批量参数。同样，具体怎么把一张业务单据翻译成借贷分录，在存储过程内部，C#不可见。

### 3.3 路径三：C#直接组装（GLM013.GenerateVoucher，被GLM040等模块调用）

已在2.5节讲过。这条路径的特点是"调用方自己在C#里把VoucherObj算好，GLM013只负责落库审核"，与前两条"调用方只给筛选条件，存储过程算金额"的模式相反。**三条路径共存，判断一张凭证的金额来源，必须先确定它走的是哪一条**。

## 4 审核联动全景

| 动作 | 联动 | 启停状态 |
|------|------|----------|
| GLM013.Add | 计算fVhGrpSeqNo、跑8步校验管道、更新现金流量表/核算项目表/余额表 | 活跃 |
| GLM013.Audit | 直通`_businessBase.Audit`，实际校验在Add阶段已经做过（Update时会再跑一次不含CheckAmount的7步管道） | 活跃 |
| GLM013.Post | 四道前置闸门+更新余额表+生成利润中心细表 | 活跃 |
| GLM013.UnPost | 系统参数`VoucherAllowUnPost`总闸+期间一致性校验+删除利润中心细表 | 活跃，受总闸约束 |
| GLM013.Delete | 冲减余额表+解绑业务凭证+删除现金流量/核算项目明细 | 活跃 |
| GLM042.EndOfPeriodClose | 生成下期期初余额+推进账簿期间指针+更新T_Sys_Period_Status | 活跃，事务保护 |
| GLM040.生成凭证 | 组装VoucherObj后调用GLM013.GenerateVoucher（Add+Audit循环，失败全回滚） | 活跃 |

## 5 Controller与DoAction端点表

| 模块 | 标准端点 | 自定义DoAction |
|------|----------|----------------|
| GLM013_VoucherController | Add/Update/Delete/Audit/UnAudit/Post/UnPost/Submit/UnSubmit/Enable/UnEnable/Import/Export/CommonQuery | `GetVoucherAssist`（取科目核算项目列表）/`InValid`/`UnInValid`（作废/反作废）/`VoucherVerification`/`UnVoucherVerification`（出纳复核/取消复核）/`GetCurPeriod`（按日期取期间）/`GetRate`（取汇率） |
| GLM015_VchTplController | Add/Update/Delete/Audit/Post/UnPost/Close/UnClose/CommonQuery | 见DoAction，含公式相关的取数据接口（`GetDataHandle`）与复制模板（`CopyDocumentHandle`） |
| GLM042_GLCloseAcctController | Add/Update/Delete/Audit/UnAudit/Post/UnPost/Submit/UnSubmit/Enable/UnEnable/Import/Export/CommonQuery | `EndOfPeriodCheck`/`EndOfPeriodClose`/`EndOfPeriodUnClose`/`GetCloseAcctAsync`/`GetCloseAcctItemAsync`（`GLM042_GLCloseAcctBusiness.cs`L188-201，switch表达式直接映射到独立Handle类） |
| GLM040_CarryOverProfitController | Add/Update/Delete/Audit/UnAudit/Post/UnPost/Submit/UnSubmit/Enable/UnEnable/Import/Export/CommonQuery | `ValidCurrentStep`（多步骤向导推进，`GLM040_CarryOverProfitBusiness.cs`L210-224，唯一自定义动作） |

**共享服务（不挂在任何单一模块的Controller下）**：`ZURU_ERP.Base.BusinessCommon.GLM.VoucherService`，被各业务模块（PUM021结算、SDM024发票等）以类库方式直接实例化调用，本身没有独立Controller。

## 6 二开指南

**扩展点清单**：
- 新增一种业务单据要自动生凭证，最简单的方式是调`VoucherService.GenVoucherByBill`（表单代码+单据ID），前提是数据库里已经配好对应的凭证模板/存储过程匹配规则；如果业务逻辑复杂到存储过程写不了，可以走GLM040的模式——自己在C#里组装`VoucherObj`，调GLM013的`GenerateVoucher`。
- 新增凭证字借贷限制规则，去`T_Fi_Voucher_Group_Acct`配置，不需要改代码，`CheckVoucherGroup`会自动读取生效。

**开发约束（铁律）**：
- 不要绕开`ValidationPipeline`直接操作`Voucher`/`Voucher_Item`表——借贷平衡、期间锁定这些校验只在这条管道里，绕过去写的数据会破坏总账的一致性。
- 涉及余额表更新（`BlanceService.UpdateBalance`/`UpdateBalance_Z`）的操作必须成对处理增删场景（Add要+、Delete要-），否则余额表会永久失真——这是"回写必须可逆"范式在总账层的体现。

## 7 技术风险

- **SQL字符串拼接**（`GLM013_VoucherBusiness.cs`Delete方法L725-730）：直接把`long`类型的`fVoucherID`拼进SQL字符串，虽然数值类型注入风险低于字符串型参数，但仍不是参数化写法，建议统一整改为参数化查询，与质量/计划模块已确认的系统性SQL拼接问题一并处理。
- **两套"凭证生成"路径的知识边界**：路径一/路径二把核心计算逻辑放进数据库存储过程（`SP_FI_GenVoucher_ByVchTpl`/`SP_FI_GenVoucher_ByBill`/`Sp_FI_EndOfPeriodCheckMultiple`），这部分逻辑不受C#单元测试覆盖、不在这次代码审查范围内，如果业务规则有误，排查路径必须切到数据库侧，C#层面看不出问题。
- **反过账总闸的两难**：`VoucherAllowUnPost`参数一旦全局关闭，所有凭证都不能反过账，包括合理的更正场景；一旦打开又是全局打开，没有更细粒度的控制（比如按凭证字或按用户角色区分谁能反过账）。

## 8 跨模块影响点

- 采购链PUM005/PUM006 Post时自动生成的暂估应付单（`APM008_APBill`），最终会通过路径二（`GenVoucherByBill`）或类似机制落到本册的GLM013凭证上——具体触发点在APM008自己的Business代码里，留给财务模块下一组"应付单与付款单"核实。
- 销售链SDM024发票、ARM004收款单同理，最终都要落到GLM013凭证。
- 成本模块FCM095/096（结算钩稽、一键核算）在`VoucherService.cs`里有专门的`GenVoucherByCOHS`系列方法（L271-420，本册未展开，留给成本模块相关组核实）。
- FCM096_OneKeyAutoCOHS这个命名与计划链已发现的`ADM025_OneKeyAutoCreate`"一键自动"命名模式相似，成本模块专册要留意核查是否存在类似的"人工路径与一键路径并行、互不知晓"的重复执行风险（范式21）。

## 附录 实体速查表

**T_Fi_Voucher（GLM013主表）**：fVoucherID、fVoucherNo、fDate、fYear、fPeriod、fYearPeriod、fAcctBookID、fAcctBookNo、fAcctBookName、fVhGrpID、fVhGrpNo、fVhGrpSeqNo、fVhGrpName、fCurrCode、fCurrName、fBukrs、fBukName、fAttach、fAttachNumber、fVchSrc、fVchSrcDesc、fFormCode、fSrcBillType、fReference、fSettleID、fSettleDocNo、fIsCashier、fCashierID、fCashier、fCashiDate、fIsInValid、fInValidID、fInValider、fInValidDate、fDebitTotalAmt、fCreditTotalAmt、fDebitSndTotalAmt、fCreditSndTotalAmt、fPostCode、fStatusCode。

**T_Fi_Voucher_Item（GLM013明细）**：fVoucherItemID、fVoucherID、fSeqNo、fAccID、fAccNo、fExplanation、fTrCurrCode、fCurrRate、fSndCurrRate、fDebitAmt、fCreditAmt、fDebitTrAmt、fCreditTrAmt、fDebitSndAmt、fCreditSndAmt、fAmt、fTrAmt、fSndAmt、fDCType、fIsAssist、fAssistDesc、fIsBank、fIsCash、fIsCashFlow、fCashFlowID、fIsQty、fQty、fPrice、fBaseQty、fBaseUnitQty、fUnitQty、fSettleID、fSettleDocNo、fCoGrpID、fProfitID。

**T_Fi_VchTpl（GLM015主表）**：fVchTplID、fVchTplNo、fVchTplName、fAcctBookID、fAcctBookName、fBukrs、fBukName、fFormCode、fVchTplFormCode、fVchTplFilterCode、fFunName、fAcctTableID、fGroupCodeName、fVhGrpFilterSql、fVhGrpFilterDesc、fVhGrpFilterForm、fIsBackData、fIsDefault、fIsSystem、fVchTplDesc、fStatusCode、fEnable。

**T_Fi_GLCloseAcct（GLM042主表）**：fAcctBookID、fAcctBookNo、fAcctBookName、fBookType、fBookTypeDesc、fStartYearPeriod、fCurYear、fCurPeriod、fCurYearPeriod、fCheckResults。

**T_Fi_CarryOverProfit（GLM040主表）**：fCarryOverProfitID、fStep、fAcctBookID、fAcctBookNo、fAcctBookName、fBukrs、fBukName、fYear、fPeriod、fVoucherDate、fVhGrpID、fVhGrpNo、fVhGrpName、fVhGrpDesc、fCarryOverType、fCarryOverTypeDesc、fCarryOverMode、fCarryOverModeDesc、fAssKindID、fAccKindCode、fAssKindName、fCarryOverDC、fVoucherResult、fVoucherNo、fGLProfitID、fMemo。
