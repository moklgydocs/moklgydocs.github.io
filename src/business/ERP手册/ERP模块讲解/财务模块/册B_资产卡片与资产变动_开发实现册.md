# 资产卡片与资产变动 · 开发实现册

AAM009_AssetCard ｜ AAM010_AssetAlter ｜ AAM005_AddReduce ｜ AAM012_AssetReduce ｜ AAM011_AssetRent

![财务模块功能菜单（中）](../../ERP模块菜单图片/财务模块%28中%29.png)

![财务模块业务流程图](../../流程图/财务模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《资产卡片与资产变动 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 AAM009_AssetCard（资产卡片主表）

真实实体：`ZURU_ERP.Base.BusinessModel/AAM/AssetCard/AAM009_AssetCard.cs`。核心落库字段（节选）：

| 字段 | 含义 |
|------|------|
| fCardID | 主键 |
| fBukrs | 公司 |
| fCardCode | 卡片编号（L59） |
| fUsingStatusID/fUsingStatusCode/fUsingStatusName | 使用状态（L156/162/168） |
| fRefCode | 来源单据追溯字段（L226） |
| fOrgVal | 原值（L299） |
| fOrgTrVal | 原值-税（L294） |
| fResidualvalue | 残值（L315） |
| fAccumDepr | 累计折旧（L330） |
| fAccumDevalue | 累计减值（L335） |
| fMonthDepr | 月折旧额（L345） |
| fDeprRate | 折旧率（L350） |
| fDeprPeriods | 折旧期数（L360） |
| fYtdDeprPeriod | 本年已折旧期数（L370） |
| fNetBookValue | 净值（L426） |
| fDeprPolicyID/fDeprMethodID | 折旧政策/方法外键（L128/145） |
| fDepreStartDate/fDepreEndDate | 折旧起止日期（L206/211） |
| fStatusCode | 单据状态（L554） |

### 1.2 AAM009_AssetCard_Alter/_Reduce/_Rent/_DeprtScale/_Evaluate（不落库的传参DTO）

`ZURU_ERP.Base.BusinessModel/AAM/AssetCard/`下同名类，`[SugarTable("", "ZURU_ERP")]`——**表名为空字符串，是纯内存参数对象**，不对应任何真实数据库表。这五个类是`OperateCardXxx`系列端点的入参形状，不是持久化实体，讲字段表时不能当成真实表结构。

### 1.3 AAM010_AssetAlter（资产变动单）

真实实体：`ZURU_ERP.Base.BusinessModel/AAM/AssetAlter/AAM010_AssetAlterMst.cs`，落库表`T_FA_Alter`；明细`AAM010_AssetAlter_Items.cs`；变动历史记录`T_FA_Alter_Record.cs`（独立于主表的记录表，`[SugarTable("T_FA_Alter_Record")]`）。

| 字段 | 含义 |
|------|------|
| fAlterID | 主键 |
| fAlterCode | 变动单号（L30） |
| fAlterType/fAlterTypeName | 变动类型（L42/48） |
| fIsAffectDepr | 是否影响折旧（L65） |
| fSourceNo/fSourceID | 来源单号（L54/59） |
| fAlterSrcType/fAlterSrcTypeDesc | 来源类型（L71/77） |
| fIsArchived/fIsStamped | 归档/盖章标记（L107/113） |
| fIsCancel/fCancelNote | 作废标记（L125/131） |

### 1.4 AAM005_AddReduce（资产新增/减少方式，自关联树形配置表）

真实实体：`ZURU_ERP.Base.BusinessModel/AAM/AddReduce/AAM005_AddReduce.cs`。关键字段：`fAddReduceID`主键、`fParentID`父级、`fAddReduceLevel`层级（Add时`SetLevel`方法自动算：父级层级+1）、`fIsSystem`系统内定标记（=true时禁止删除）。

### 1.5 AAM012_AssetReduce（资产减少单）

真实实体：`ZURU_ERP.Base.BusinessModel/AAM/AssetReduce/AAM012_AssetReduceMst.cs`，明细`AAM012_AssetReduce_Items.cs`。

| 字段 | 含义 |
|------|------|
| fAssetReduceID | 主键 |
| fAssetReduceCode | 减少单号（L36） |
| fAssetReduceScrType | 减少类型（L57，关联AAM005） |
| fIsAffectDepr | 是否影响折旧（L63） |
| fVoucherItemID/fBVoucherID | 凭证关联（L113/118） |
| fOrderAffirm/fAffirmManID | 确认人相关（L103/108） |

### 1.6 AAM011_AssetRent（资产租赁单）

真实实体：`ZURU_ERP.Base.BusinessModel/AAM/AssetRent/AAM011_AssetRent.cs`，明细`AAM011_AssetRent_Item.cs`。

| 字段 | 含义 |
|------|------|
| fAARentID | 主键 |
| fCardID/fCardCode | 关联资产卡片（L44/49） |
| fCustID/fCustName | 承租方（L64/69） |
| fRentStartDate/fRentEndDate/fTermMonths | 租期（L74/79/84） |
| fMonthRent/fTotalRentAmt | 租金（L94/89） |
| fTaxRent/fTaxCode/fTaxRate | 税额（L104/109/114） |

## 2 生命周期与源码深读

### 2.1 AAM009的五个"直改卡片"端点（CardAlter.cs等分部类）

```
OperateCardAlter(List<AAM009_AssetCard_Alter> alters)   —— CardAlter.cs L20
OperateCardDeprt(List<AAM009_AssetCard_DeprtScale>)      —— CardDeprt.cs L16
OperateCardEvaluate(List<AAM009_AssetCard_Evaluate>)     —— CardEvaluate.cs L20
OperateCardReduce(List<AAM009_AssetCard_Reduce>)         —— CardReduce.cs L18
OperateCardRent(List<AAM009_AssetCard_Rent>)             —— CardRent.cs L17
```

【伪代码提炼，逐字源码见AAM009_AssetCardBusiness.cs L653-677】
```
DoAction(action, o)
  action=="OperateCardAlter" → 反序列化为List<AAM009_AssetCard_Alter> → 调用OperateCardAlter
  action=="OperateCardReduce" → 同理 → OperateCardReduce
  action=="OperateCardRent" → 同理 → OperateCardRent
  action=="OperateCardDeprt" → 同理 → OperateCardDeprt
  action=="OperateCardEvaluate" → 同理 → OperateCardEvaluate
  action=="PayBill" → 转发ModuleLoader.LoadModule到AAM011_AssetRentBusiness.GenARAble（L1094/1098）
```

业务翻译：这五个方法直接以内存对象为入参，找到对应的`AAM009_AssetCard`记录后修改字段并保存，全程不经过`_businessBase.Add/Audit/Post`这套标准生命周期封装，因此不会触发标准的凭证生成钩子、不会落地到`T_FA_Alter`/`T_FA_AssetReduce`一类正式记录表。**全仓库grep确认，AAM010/AAM012/AAM011的Business文件里没有一处调用这五个方法**——它们是与正式单据流程平行、互不调用的两条路径。

### 2.2 AAM010资产变动单的Post/UnPost（`AAM010_AssetAlterBusiness.cs`）

【伪代码提炼，逐字源码见L245-291】
```
Post(entity)
  _businessBase.Post(entity) → 标准过账
  重新查询mst、明细
  若mst.fIsAffectDepr==true → 调用UpdateFACard(entity, oper=1)   // L257
  若公司启用总账（AAMCommon.CheckEnableGL） →
    VoucherService.GenVoucherByBill(fFormCode, fDocIDs) 生成凭证   // L268-274
    若失败 → 提示"当前单据没有配置凭证模板"，但result.success仍为true，不阻断
  返回result
```

```
UnPost(entity)
  ……
  若mst.fIsAffectDepr==true → UpdateFACard(entity, oper=-1)   // L319
```

业务翻译：折旧影响的联动只在`fIsAffectDepr=true`时触发，`oper`参数的符号（+1/-1）保证Post与UnPost对卡片字段的影响完全对称可逆。凭证生成走的是"表单代码+单据ID"路径（`GenVoucherByBill`），与财务链第一组"凭证与结账"册记录的三条凭证生成路径中的第②条完全对应——本组是那条路径的一个具体调用方。

`UpdateFACard`私有方法定义在L568/581（两个重载），核心逻辑是根据变动类型和`oper`符号调整卡片的原值/累计折旧/净值字段，具体计算公式属于机械字段赋值，此处不逐行摘录，二开时直接定位这两个方法即可。

`DoAction`分发（L362起）额外挂了一个`"UpdateFACard"`具名动作（L368-399），接收`UpdateFACardRequest`（含`BillIds`批量单号+`Oper`符号），供财务期末结账（AAM099）批量触发用，见2.4。

### 2.3 AAM012资产减少单的Post/UnPost（`AAM012_AssetReduceBusiness.cs`）

结构与AAM010高度相似：Post（L290）内部`UpdateFACard(entity, 1)`（L313），UnPost（L340）内部`UpdateFACard(entity, -1)`（L374）。`DoAction`同样挂了`"UpdateFACard"`具名动作（L424-426起）。**这是AAM010/AAM012各自独立实现的同名方法**，不是共享代码——两个模块各自维护一份"改卡片"逻辑，不是调用同一个公共类。

### 2.4 AAM099期末结账批量调用AAM010/AAM011的UpdateFACard/CloseGenARAble

财务期末结账模块`AAM099_FinancialClosingBusiness.cs`（L795/L855）用`ModuleLoader.LoadModule("AAM011_AssetRent.Business","AAM011_AssetRentBusiness","CloseGenARAble",...)`批量触发资产租赁的应收生成；AAM010/AAM012各自的`FinanceProcess.cs`里也有`CloseAccountBatchUpdateFACard`/`CloseAccountBatchAudit`/`CloseAccountBatchPost`这类"期末批量收尾"方法，被AAM099统一编排调用——这是本系统"期末结账"动作跨模块编排的一个具体实例，AAM099本身超出本组范围，只标注调用关系。

### 2.5 AAM005新增即自动审核

【伪代码提炼，逐字源码见AAM005_AddReduceBusiness.cs L54-68】
```
Add(entity)
  SetDefault(entity)         // fIsSystem=false
  SetLevel(entity)            // 查fParentID对应父级，fAddReduceLevel=父级层级+1
  addResult = _businessBase.Add(entity)
  若addResult.success → 立即调用 this.Audit(entity)
  返回addResult
```

业务翻译：这是配置类基础数据的典型写法——不需要人工审核这道关卡，新增即视为生效，`Audit`调用只是为了让`fStatusCode`落在"已审核"状态，配合下游引用校验用。

### 2.6 AAM011资产租赁生成应收（GenARAble）与fDealingsSrcType="12"

`AAM011_AssetRentBusiness.cs`L544起定义`GenARAble(AAM011_AssetRent entity, PeriodStatus? periodStatus)`，L686一行`_mst.fDealingsSrcType = "12";`——这个赋值把生成的应收记录标记为"资产租金"来源。销售链事实库记录的ARM004收款单"资产租金回写（fDealingsSrcType=12）"，其数据源头正是这一行代码。

调用入口有两条：①AAM011自己的Controller `PayBill`端点（L38-39）直接调用；②AAM009资产卡片Controller的`PayBill`端点通过`ModuleLoader.LoadModule`跨模块转发过来（AAM009_AssetCardBusiness.cs L1094-1098）——两个前端入口，同一个后端方法。

## 3 转单机制

本组四张业务单据（AAM010/012/011/005）没有像PUM/SDM链那样的独立`TransOrder\`过滤器目录，也没有互相之间的正式转单关系——它们都是"发起动作→直接改AAM009卡片字段"的单层结构，不存在"A单据转B单据"的下推链路。唯一的跨模块传递是：

- AAM010/012 Post → `VoucherService.GenVoucherByBill`（表单代码+单据ID）→ 凭证与结账组已讲过的GLM013凭证生成收口路径。
- AAM011 → `GenARAble` → 应收体系（ARM），`fDealingsSrcType="12"`标记来源。
- QMM040设备验收（质量链已讲）→ 存储过程`AAM_AssetCard_Add` → 生成/更新AAM009卡片，是本组唯一的"上游转入"关系。

## 4 审核联动全景

| 单据 | 审核/过账联动 | 启停状态 |
|------|--------------|----------|
| AAM010 | Post时按`fIsAffectDepr`联动`UpdateFACard`调整卡片；启用总账时联动生成凭证 | 活跃 |
| AAM012 | Post时联动`UpdateFACard`调整卡片（清零净值/停止折旧等） | 活跃 |
| AAM011 | 联动`GenARAble`生成应收（`fDealingsSrcType=12`） | 活跃 |
| AAM005 | Add时联动自动Audit | 活跃 |
| AAM009 `OperateCardXxx` | **不联动**任何正式审核/凭证生成，直接改字段 | 活跃但与正式流程平行，见2.1 |

## 5 Controller与DoAction端点表

| 模块 | 端点 | 业务含义 |
|------|------|----------|
| AAM009_AssetCardController | 标准CRUD（Add/Update/Delete/Audit等，走通用DoAction路由） | 卡片基础操作 |
| AAM009_AssetCardController | OperateCardAlter/Reduce/Rent/Deprt/Evaluate | 直改卡片快捷通道，见2.1 |
| AAM009_AssetCardController | PayBill | 转发到AAM011.GenARAble |
| AAM009_AssetCardController | ImportCard | 批量导入资产卡片 |
| AAM009_AssetCardController | GetDepreciationCodeInfo/GetDepartmentInfo/GetAccountPolicyAssetInfo | 卡片编辑页的下拉基础数据查询 |
| AAM010_AssetAlterController | 标准CRUD + GetDate | 资产变动单标准生命周期 |
| AAM010（Business内DoAction） | UpdateFACard | 期末批量收尾专用（AAM099调用） |
| AAM012_AssetReduceController | 标准CRUD + GetDate | 资产减少单标准生命周期 |
| AAM012（Business内DoAction） | UpdateFACard | 同上，期末批量收尾专用 |
| AAM011_AssetRentController | 标准CRUD + PayBill + IdentifyWriteback + GetDate | PayBill见2.6；IdentifyWriteback超出本组范围，未展开 |
| AAM005_AddReduceController | 标准CRUD（无自定义端点） | 纯配置表维护 |

## 6 二开指南

**扩展点**：
- 若需新增资产变动/减少的类型，先在AAM005新增对应"方式"记录（注意`fIsSystem`不要设为true，否则后续无法通过前端删除调整）。
- 若需要批量初始化历史资产数据，AAM009的`OperateCardXxx`系列端点是现成的快捷通道，但要清楚它绕开了正式留痕机制，仅建议在初始化/迁移脚本里使用，不要作为日常业务入口暴露给终端用户。

**开发约束（铁律）**：
- 修改`AAM009_AssetCard`表结构或核心字段（原值/累计折旧/净值）前，必须同时检查AAM010/012各自的`UpdateFACard`方法与AAM009的`OperateCardXxx`系列端点——**两套逻辑各自独立维护同一张表的一致性，改一处不会自动同步另一处**。
- `AAM005_AddReduce`的删除前必须先跑`CheckReference`同款校验逻辑，任何直接操作数据库删除该表记录的运维脚本都会绕开这层保护，导致下游单据出现"方式已不存在"的悬空引用。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 正式流程与直改端点并存，双写不同步风险 | AAM009的`OperateCardXxx`系列 vs AAM010/012各自的`UpdateFACard` | 两套逻辑分别独立实现，未来任一方修改字段联动规则都需要人工同步到另一方，否则两条路径算出的卡片状态会不一致 |
| 凭证生成失败不阻断保存 | AAM010.Post（L280-287）catch异常后直接返回`success=true`只提示消息 | 用户可能忽略"未配置凭证模板"提示，导致资产变动已生效但账务侧没有对应凭证，需要财务侧另行核对 |
| `UpdateFACard`同名方法各自独立实现 | AAM010/AAM012 | 表结构跨模块重复维护的又一实例，同本知识库已记录的"表结构/代码跨项目重复声明"架构惯例 |

## 8 跨模块影响点

- **上游**：质量链《生产检验单与设备验收》册的QMM040设备验收单，是AAM009卡片的主要生成来源（存储过程`AAM_AssetCard_Add`）。
- **下游**：AAM010/012的Post动作最终收口到财务链《凭证与结账》册讲过的`VoucherService.GenVoucherByBill`凭证生成路径；AAM011的`GenARAble`把资产租金送入应收/收款体系，与销售链《销售发票收款核销》册的ARM004收款单`fDealingsSrcType=12`字段直接对应。
- **平行风险**：AAM009的`OperateCardXxx`直改端点是本组独立发现的一类"绕过正式Business层"案例，与生产链PPM034批量工具绕过PPM013/PPM003校验、计划链ADM025全自动流水线绕过人工投放路径属于同一类设计风险，建议纳入《全局精髓与模块关联册》"5 已知技术与安全风险清单"。

## 附录：实体速查表

**AAM009_AssetCard**（表名待运行时确认，实体类未在本组代码片段中显式看到`[SugarTable]`具体字符串，字段来源为`ZURU_ERP.Base.BusinessModel/AAM/AssetCard/AAM009_AssetCard.cs`）：fCardID、fBukrs、fCardCode、fUsingStatusID/Code/Name、fRefCode、fOrgVal、fOrgTrVal、fResidualvalue、fAccumDepr、fAccumDevalue、fMonthDepr、fDeprRate、fDeprPeriods、fYtdDeprPeriod、fNetBookValue、fDeprPolicyID、fDeprMethodID、fDepreStartDate、fDepreEndDate、fStatusCode。

**T_FA_Alter**（AAM010主表）：fAlterID、fBukrs、fAlterCode、fAlterDate、fAlterType、fAlterTypeName、fSourceNo、fSourceID、fIsAffectDepr、fAlterSrcType、fAlterSrcTypeDesc、fRemark、fAttach、fAttachNumber、fPrintCount、fIsArchived、fIsStamped、fArchivedNote、fIsCancel、fCancelNote。

**T_FA_Alter_Record**（AAM010变动历史记录表，独立于主表）。

**AAM005_AddReduce**：fAddReduceID、fParentID、fAddReduceLevel、fAddReduceCode、fIsSystem。

**AAM012_AssetReduceMst**：fAssetReduceID、fBukrs、fBukName、fAssetReduceCode、fAssetReduceDate、fSourceNo、fSourceID、fAssetReduceScrType、fIsAffectDepr、fRemark、fEnable、fEnableID/Na/Date、fIsCancel、fCancelNote、fOrderAffirm、fAffirmManID、fVoucherItemID、fBVoucherID。

**AAM011_AssetRent**：fAARentID、fBukrs、fBukName、fAARentCode、fAARentDate、fCardID、fCardCode、fAssetCode、fAssetName、fCustID、fCustName、fRentStartDate、fRentEndDate、fTermMonths、fTotalRentAmt、fMonthRent、fTotalfActRent、fTaxRent、fTaxCode、fTaxRate。

**AAM009_AssetCard_Alter/_Reduce/_Rent/_DeprtScale/_Evaluate**：`[SugarTable("", "ZURU_ERP")]`，不落库，纯内存传参DTO，字段随各自Operate方法的业务需要定义，不构成正式表结构，不在此展开逐字段。
