# 领料退回 · 开发实现册

PPM005_WOConsumptionRet ｜ PPM052_WOCnsmpRetReq

![生产模块功能菜单](../../ERP模块菜单图片/生产模块.png)

![生产模块业务流程图](../../流程图/生产模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《领料退回 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 PPM005_WOConsumptionRet（主表）

真实表：`T_InvD_DocMst_PP`（`PPM005_WOConsumptionRet.cs` L10）——**与PPM003工单消耗共享同一张物理表**（PPM003_WOConsumption.cs同样`[SugarTable("T_InvD_DocMst_PP","ZURU_ERP")]`），是"物理表按业务语义复用"范式在生产模块的具体落地，靠主表`fTrType`（RCT-WOI/ISS-TRO/RCT-TR）区分领料消耗方向与领料退回方向。

主表关键字段（落库）：`fDocMstID`主键、`fDocNo`单号、`fBukrs`公司、`fPlantID/fPlantCode`工厂、`fDepartID/fDepartCode`车间、`fLocID/fLocCode`仓库、`fPickingRules`拣货规则、`fIsLocation`是否带仓位、`fCntSourceType`来源类型、`fRefCode`参考编码、`fReqID/fReqNo`退料申请单ID/号、`fReqstnrID/fReqstnrName`申请人、`fStatusCode`审核状态、`fPostCode`过账状态、`fTrType`事务类型、`fSubTrType`子事务类型、`fIsUpdQty`是否更新数量、`fPostingID`过账凭证ID、`fIsBackFlush`是否倒冲（恒为false）、`fCommitCode`提交状态、`fPostingYear/fPostingPeriod`记账年月、`fFunCode`功能代号（"PP05"）。

前端选单辅助字段（IsIgnore不落库）：`SelectSUBWODetail`/`SelectWoDetail`/`SelectPoDetail`/`SelectREQDetail`。

### 1.2 PPM005_WOConsumptionRetItem（明细）

真实表：`T_InvD_DocItem_PP`（与PPM003_WOConsumptionItem共享，L10）。关键字段：`fDocItemID`主键、`fDocMstID`、`fDocItemNo`行号、`fWIssueID/fWIssueNo/fWIssueItemSeq/fWIssueItemID`关联PPM013领料单、`fIssReqNo/fIssReqSeqNo`关联退料申请、`fIsswoiDocNo/fIsswoiDocItemNo/fIsswoiDocItemID`关联PPM003消耗记录、`fPoBillCode/fPoOrderSeq/fPoItemID/fPoBillID`关联采购订单、`fOthOrdItem/fOthOrdItemID`关联委外明细、`fWOrderID/fWOrderNo/fWOrderSeqNo/fWOrderTypeID`工单信息、`fProdID/fProdRefID/fProdCode`物料、`fMustReturnQty`本行可退上限、`fTrScrQtq`退料数量（辅助单位）、`fTrQtq`退料数量（基本单位）、`fBaseUnitQty/fUnitQty`单位换算、`fBatchNo/fSerialNo`批次序列号、`fProdPrice/fPricePer`计价、`fInvAmt/fInvTrAmt/fInvSndAmt`金额（原币/交易币/第二本币）、`fCurrCode/fTrCurrCode/fSndCurrCode/fCurrRate/fSndCurrRate`币别汇率、`fLocID/fLocationID`仓库仓位、`fIsBatch/fIsNeedSN`批次序列号管理标记。

### 1.3 PPM052_WOCnsmpRetReq（退料申请主表）与PPM052_WOCnsmpRetReqDetail（明细）

真实表：`T_PPD_IssueRetReq_Master`/`T_PPD_IssueRetReq_Item`（`PPM052_WOCnsmpRetReq.cs`L10、`PPM052_WOCnsmpRetReqDetail.cs`L10）——**独立于PPM005，不共表**，与领料申请PPM049的`T_PPD_IssueReq_Master`/`T_PPD_IssueReq_Item`按同一套命名规范各自建表（IssueReq领料申请 vs IssueRetReq退料申请），退料申请和领料申请是两张平行的独立表，不是共表复用。

关键字段：主表`fIssRetReqID/fIssRetReqNo`、`fDocNo`（下游PPM005执行单据号，有值即锁死后续操作）、`fWorkshop`车间、`fReqstnrID/fReqstnrName`申请人、`fRefCode`；明细`fWIssueItemID`关联领料单明细、`fIsswoiDocItemID`关联消耗记录明细、`fCProdID/fCProdCode`物料、`fQty`申请数量（辅助单位）、`fBaseQty`基本单位数量。

## 2 生命周期与源码深读

### 2.1 PPM005.Add——策略路由入口

```
PPM005_WOConsumptionRetBusiness.Add（L87-115）
  //[CusAction(nameof(CheckAop))]  ← 特性被注释，CheckAop.cs整个Before方法（27-899行的完整校验+定价+仓位+序列号逻辑）是孤儿代码，从未挂载
  new AddProcess(validationContext) → proxyBusiness.BeforeOperate(processor)
  → 有错误则中断，否则 _businessBase.Add(entity) → AfterAddOperate
```

真正生效的校验入口是`Application/AddProcess.cs`驱动的Strategy+责任链，不是`CheckAop.cs`。`CheckAop.cs`（899行完整实现，含库存校验、行校验、标准价/移动平均价取价`GetSVProdPrice`、批次序列号校验、金额精度计算）与Application层新架构功能高度重叠——是本系统"旧AOP单体校验→新Strategy+责任链架构"迁移过程中留下的第二个孤儿实例（第一个是PPM003的`CheckAop.cs`/`NewCheckAop.cs`），说明这不是孤立的一次代码遗留，是"工单用料"这一类模块（PPM003/PPM005）验证架构迁移时的**系统性**留痕模式。

### 2.2 PPM005.Audit/UnAudit——共用同一个Aop，会计期间真实生效

```
[CusAction(nameof(AuditAop))]
Audit（L244-261）：PeriodDateCheck → _businessBase.Audit → 若系统参数InvDocAutoPostAfterApprove对该公司开启，
                  则ModuleLoader.LoadBusinessModule触发Post
UnAudit（L268-278）：PeriodDateCheck → _businessBase.UnAudit
```

`AuditAop.Before`（L17-86）对`WO`/`SUBWO`/`REQ`/`WOCO`来源校验关联工单是否挂起（`fIsSuspend`，联表`T_PPD_Work_Issue_Master`→`PPM001_WorkOrderMulti_Item`→`PPM001_WorkOrderMulti`，L32-44——证实PPM013领料单挂在**Multi工单体系**下，不是直接挂PPM001主表），对`SUBPO`来源校验委外明细是否已结案（L58-83）。**Audit与UnAudit共用同一个AuditAop类**，同一套挂起/结案校验对两个方向都生效。

`PeriodDateCheck`（主文件L734-742）直接查`PPM005_WOConsumptionRet`当前记账日期做期间校验，**与PPM003的`AuditAop.cs`/`PostAop.cs`会计期间校验被注释形成对照**——同一类"工单用料"单据，两张镶像单据在这条红线上的生效状态不一致，讲解/二开时必须分别验证，不能假设一致。

### 2.3 PPM005.Post——过账六步，回写三类来源单据

```
【伪代码提炼，逐字源码见L403-454】
Post(entity)
  PeriodDateCheck → 不通过则返回
  CheckReceiptItemLoc("Post",...) → 仓位属性校验（RCT方向禁止入仓/禁止出仓/仓位状态）→ 不通过则返回
  _businessBase.Post(entity) → 不通过则返回
  更新workIssue_Details/pum_PurchaseOrders（Strategy阶段已计算好的回写对象，直接落库）
  若fCntSourceType=="REQ"：
    查PPM052_WOCnsmpRetReq → 不存在则拦截"退料申请单不存在，请检查！"
    → 置fCloseCode=Close，回写关闭人/关闭时间 → 更新wOCnsmpReq_Details/wOCnsumptItems
  重新查询mst.fTrType → 组装StockUpdateEntity(fPostFlag=1) → stockCommon.UpdateStock生成库存事务
```

UnPost（L463-521）是Post的镜像：仓位校验方向相反（`CheckReceiptItemLoc`内部按"Post的RCT行"/"UnPost的ISS行"分别校验禁止出/入仓属性）、REQ来源把PPM052退料申请状态改回`fCloseCode=0`未结案、`StockUpdateEntity.fPostFlag=0`反向冲减库存事务，并在系统参数`InvDocAutoPostAfterApprove`开启时联动触发UnAudit。

### 2.4 PPM005.Delete——四类来源各自的回退分支

```
【伪代码提炼，逐字源码见L168-237】
Delete(entity)
  查本单明细（fCntSourceType=="WOCO"时不过滤fTrType，否则排除ISS-TRO行）
  若来源∈{WO,SUBWO,WOCO}：回写PPM013_WorkIssue_Detail.fSelRetQty/fBaseSelRetQty（减去本次退料量）
  若来源==SUBPO：回写PUM004_PurchaseOrder_OutsourcingOrder.fSelRetQty/fBaseSelRetQty
  若来源==WOCO：回写PPM003_WOConsumptionItem.fRetQty（减去本次退料量）
  若来源==REQ：把PPM052_WOCnsmpRetReq.fDocNo置空、明细fSelRetQty/fBaseSelRetQty清零（解除申请单锁定）
  DeleteInvHistItem：显式删除T_InvD_TrHistMst与T_InvD_TrHistItem（与库存链INV006 UnAudit"配套删除交易历史代码被注释"形成对照——本处显式保留删除逻辑，未见孤儿数据风险）
  _businessBase.Delete(entity)
```

### 2.5 Strategy层路由与WorkIssueDecorator装饰器

```
ValidationStrategyFactory（Common/ValidationStrategyFactory.cs L8-15）：
  "WO"    → WorkIssueDecorator(WorkOrderStrategy)
  "SUBWO" → WorkIssueDecorator(SubWorkOrderStrategy)
  "REQ"   → WorkIssueDecorator(RequisitionStrategy)
  "SUBPO" → PurchaseOrderStrategy（不经装饰器，直接策略）
  "WOCO"  → WOConsumptionStrategy（不经装饰器，直接策略）
```

`WorkIssueDecorator.ValidateAsync`（L25-36）先跑`ValidWorkIssueRelation`（校验领料单存在/未结案/未挂起/来源类型与工单类型匹配/未过保质期，L43-153，联表`T_PPD_Work_Issue_Master`→`PPM001_WorkOrderMulti_Item`→`PPM001_WorkOrderMulti`→`BDM034_WorkOrderType`），通过后才委托给内层策略做各来源特有的数量回写——是Decorator模式包装Strategy模式的组合用法，`WO`/`SUBWO`/`REQ`三种来源共用领料单校验外壳，`SUBPO`/`WOCO`两种来源因为不涉及PPM013领料单，直接跳过装饰器。

`WOConsumptionStrategy.ValidateAsync`（Strategy/WOConsumptionStrategy.cs L16-108）是`WOCO`来源的核心：查PPM003消耗记录（`fMustReturnQty=消耗数量-已退数量`）、按`fIsswoiDocItemID`分组汇总本次退料汇总量与上限比较（超额拦截`PPM005_WoCo_OverRetQty`）、Add/Update/Delete三种operate分支各自增减`consumptionItemList[].fCurrQty`（内存暂存，实际落库交给Post阶段），最终统一回写`workIssue_Details[].fSelRetQty`与`wOCnsumptItems[].fRetQty`（L97-107）。

### 2.6 PPM005Common.VaildReturnQtyAsync——记账日期防超发校验

```sql
-- Actions/PPM005Common.cs L271-280（WO/REQ来源）
SELECT a.fWIssueItemID,
       SUM(CASE WHEN b.fTrType = 'ISS-WOI' THEN a.fTrQtq ELSE 0 END) AS fTrQtq_Iss,
       SUM(CASE WHEN b.fTrType = 'RCT-WOI' THEN a.fTrQtq ELSE 0 END) AS fTrQtq_Rct
FROM T_InvD_DocItem_PP a WITH(NOLOCK)
INNER JOIN T_InvD_DocMst_PP b ON a.fDocMstID = b.fDocMstID
INNER JOIN STRING_SPLIT('{issueItemIds}', ',') s ON a.fWIssueItemID = TRY_CAST(s.value AS INT)
WHERE b.fCntSourceType IN('WO','REQ')
  AND b.fTrType IN('ISS-WOI', 'RCT-WOI')
  AND ((b.fTrType = 'ISS-WOI' AND b.fPostCode = 30) OR (b.fTrType = 'RCT-WOI' AND b.fStatusCode = 20))
  AND b.fPostingDate <= {记账日期} {AND b.fDocMstID <> 本单ID}
GROUP BY a.fWIssueItemID
```

判定：`findItem.fTrQtq_Iss - findItem.fTrQtq_Rct - item.fTrQtq < 0`则拦截。错误消息原文："{记账日期}前生产用料单{单号} 行{行号} 退料数量超过发料数量,请修改记账日期或使用部门相关的其他入库单"（L305）——措辞与采购退货`PUM006`的"请修改记账日期或使用供应商相关的其他出库单"高度相似，是同一内控范式跨模块复用时连措辞模板都复用了。`WOCO`来源走另一条更简单的SQL（L312-327），只校验"当前记账日期不能小于发料单的记账日期"。

### 2.7 PPM052核心方法

```
【伪代码提炼，逐字源码见Business.cs L61-172】
CheckQty(entity)
  按fWIssueItemID分组：可用余量 = 领料单明细(fStockQty-fSelRetQty-fSelScrapQty-fConsumeQty) + 本次删除量 + 修改前已占用量 - 本次新增量 - 本次修改量
  按fIsswoiDocItemID分组：可用余量 = 消耗记录(fTrScrQtq-fRetQty) + 本次删除量 + 修改前已占用量 - 本次新增量 - 本次修改量
  任一余量<0 → 拦截"发料单{0}行{1}物料{2}申请数量超过可退货数量！"
  CheckSnQty：序列号管理物料的申请数量必须为整数
```

```
Audit（L409-425）
  _businessBase.Audit
  → SysConfigCommon().GetCheckValue("IsReqAutoGenInvDoc")   // 第四次出现该配置键
  → 打开：ModuleLoader.LoadBusinessModule("PPM005_WOConsumptionRet","GenerateVoucher", autoGenerateVoucher, out result)
         （fFromVoucherTypeCode="PPM052_WOCnsmpRetReq"，PPM005.GenerateVoucher走AutoAddProcess生成执行单并回写fDocNo）
  → 关闭：仅停留在"已审核未生成执行单"
```

`WriteBack`（L312-381）用拼接原生SQL的方式批量回写`T_PPD_Work_Issue_Item.fSelRetQty/fBaseSelRetQty`与`T_InvD_DocItem_PP.fRetQty`——绕过了实体层Update，直接执行拼接好的`update...;update...`语句串（L362-364/372-373），Add/Update按数量差值增量回写，Delete按负值冲回。

`CheckDown`（L702-711）在UnAudit/Close/UnClose三处调用，重新查库确认`fDocNo`是否为空，防止"用户打开了窗口、按钮还显示可操作，但下游已经异步生成了执行单"这类竞态。

## 3 转单机制

PPM052→PPM005没有走标准的"选单/TransOrder过滤器"机制，是`ModuleLoader.LoadBusinessModule`进程内直接调用目标模块的`GenerateVoucher`（本质是`AutoAddProcess`驱动的Strategy校验+落库），字段映射靠`AutoGenerateVoucher`这个简单DTO（`FromVoucherId`/`FromVoucherCode`/`FromVoucherTypeCode`/`FromVoucherTypeName`）传递来源单据标识，具体字段展开发生在`AutoAddProcess`内部（与`AddProcess`共用同一套Strategy工厂，只是`ValidationContext.FromVoucherId`有值，触发按来源ID反查明细而不是依赖前端传入的`lstItem1`）。

## 4 审核联动全景

| 联动 | 触发点 | 启停状态 |
|------|--------|----------|
| 审核后自动过账 | Audit成功后查`InvDocAutoPostAfterApprove`配置公司清单 | 按公司参数配置，非全局开关 |
| 反过账后自动反审核 | UnPost成功后同一参数判断 | 与上面共用同一配置键，方向相反 |
| 来源REQ联动关闭/取消关闭退料申请单 | Post/UnPost内直接操作PPM052状态字段 | 活跃 |
| PPM052审核自动生成PPM005执行单 | 系统参数`IsReqAutoGenInvDoc` | 按参数配置，第四个使用该键的模块 |
| 工单挂起阻断退料审核 | AuditAop.Before联表校验`fIsSuspend` | 活跃，对WO/SUBWO/REQ/WOCO来源生效 |

## 5 Controller与DoAction端点表

| 端点/DoAction | 所属类 | 业务含义 |
|---------------|--------|----------|
| Add/Update/Delete/Audit/UnAudit/Post/UnPost | PPM005_WOConsumptionRetBusiness | 标准生命周期 |
| DoAction("PPM005CalAmount") | 同上 | 按单位换算+精度计算退料数量（基本单位） |
| DoAction("GetDataSourceByBatch"/"GetDataSourceBySerial") | 同上 | 批次/序列号下拉数据源，按来源类型（WO用主表条件拼接，其他走通用配置） |
| DoAction("GetREQList") | 同上 | 按参考号或申请单ID反查未生成执行单的PPM052退料申请及其明细 |
| DoAction("GetDataSourceNew") | 同上 | 来源用料明细开窗，按当前登录用户可见仓库过滤仓位选项 |
| GenerateVoucher | 同上 | 供PPM052跨模块调用的"自动生单"入口，走AutoAddProcess |
| Add/Update/Audit/UnAudit/Close/UnClose | PPM052_WOCnsmpRetReqBusiness | 标准生命周期，UnAudit/Close/UnClose均先CheckDown |
| DoAction("GetDetails"/"GetWorkOrderDetails"/"GetDataSource") | 同上 | 明细行/工单选单开窗数据源 |

## 6 二开指南

- 新增退料来源类型（第六种`fCntSourceType`）：在`ValidationStrategyFactory`注册新策略实现`IValidationStrategy`，决定是否需要`WorkIssueDecorator`包装；同步在`CheckReceiptItemLoc`/`InvCheck`里补充该来源类型的仓位/库存校验分支，否则会静默走到`else`分支被当成默认仓库校验规则处理。
- 铁律：修改`fCntSourceType`相关判断分支时，必须同时检查`PPM005Common.InvCheck`（`cntSourceType.StartsWith("SUB")`分支）、`VaildReturnQtyAsync`（只覆盖WO/REQ/WOCO三种，SUBWO/SUBPO未见对应校验，是潜在缺口）、`WorkIssueDecorator.ValidWorkIssueRelation`三处是否需要联动更新，三处校验逻辑独立维护，不共享同一份判断表。
- 不要在`CheckAop.cs`/`NewCheckAop.cs`（若存在同类孤儿文件）里改代码指望它生效——先确认`[CusAction]`特性是否被注释。

## 7 技术风险

- **`CheckAop.cs`899行完整校验逻辑是孤儿代码**（Add的`[CusAction(nameof(CheckAop))]`被注释）——与Application层Strategy架构并存但从不触发，若未来有人误以为改这个文件能生效，会白白浪费排查成本。
- **`VaildReturnQtyAsync`未覆盖`SUBWO`/`SUBPO`两种来源的记账日期防超发校验**——只有WO/REQ（走`fTrType IN('ISS-WOI','RCT-WOI')`）和WOCO两条SQL分支，委外来源的退料在这一维度校验存在缺口。
- **`WriteBack`方法用字符串拼接原生SQL批量更新**（L362-364/372-373），数值直接插值拼接进SQL文本，虽然是内部计算出的decimal值不是用户直接输入，注入风险低，但缺乏参数化查询的一致性，且绕过了SqlSugar的实体变更追踪，日后排查"这个字段是谁改的"会失去ORM层面的可追溯性。
- **`PPM005CalAmount`与PPM003对应换算逻辑各自独立实现**（均需要单位换算+精度四舍五入），未共享同一个计算方法，两处代码一旦有一处修改精度舍入规则容易产生不一致。

## 8 跨模块影响点

- 回写PPM013领料单（`fSelRetQty`/`fBaseSelRetQty`）——影响库存链第一组"其他收发与报废"里提到的耦合关系对称面：领料退回和领料本身共同决定PPM013的净领用额。
- 回写PPM003消耗记录（`fRetQty`，WOCO来源）——直接影响工单在制成本的物料归集口径，退料多退少退会反映在下次成本重算时的用料明细。
- 回写委外采购订单委外明细（`fSelRetQty`/`fBaseSelRetQty`，SUBPO/SUBWO来源）——与采购链"委外采购"册讲的委外物料在途记账是同一套字段体系，退料会冲减委外供应商在途占用。
- 触发库存事务（`T_InvD_TrHistMst/Item`）——最终落到库存链已验证的交易历史表，PPM005的Delete显式清理交易历史，可与库存链INV006"反审核未清理交易历史"的技术风险对照阅读。
- PPM052审核联动PPM005执行单生成——共享配置键`IsReqAutoGenInvDoc`第四次出现（此前INV022/INV025/PPM049/PPM003），是"申请→执行"模式跨越采购/库存/生产三大模块的同一治理开关。

## 附录 实体速查表

**T_InvD_DocMst_PP（PPM005主表字段，节选自PPM005_WOConsumptionRet.cs）**

| 字段 | 中文注释 |
|------|----------|
| fPlantID/fPlantCode/fPlantName | 工厂ID/编码/名称 |
| fDocNo | 单据编号 |
| fPostingDate | 记账日期 |
| fDepartID/fDepartCode/fDepartName | 车间部门 |
| fLocID/fLocCode/fLocName | 仓库 |
| fPickingRules/fPickingRulesDesc | 拣货规则 |
| fIsLocation | 是否带仓位 |
| fCntSourceType/fCntSourceTypeDesc | 来源类型 |
| fRefCode | 参考编码 |
| fReqID/fReqNo/fReqstnrID/fReqstnrName | 退料申请单信息 |
| fStatusCode/fStatus | 审核状态 |
| fPostCode/fPost | 过账状态 |
| fTrType/fSubTrType | 事务类型/子类型 |
| fIsUpdQty | 是否更新数量 |
| fPostingID | 过账凭证ID |
| fIsBackFlush | 是否倒冲 |
| fCommitCode/fCommit | 提交状态 |
| fPostingYear/fPostingPeriod | 记账年月 |
| fFunCode | 功能代号 |

**T_PPD_IssueRetReq_Master/Item（PPM052，节选）**

| 字段 | 中文注释 |
|------|----------|
| fIssRetReqID/fIssRetReqNo | 退料申请单ID/编号 |
| fDocNo | 下游执行单据号 |
| fWorkshop | 车间 |
| fReqstnrID/fReqstnrName | 申请人 |
| fWIssueItemID | 关联领料单明细 |
| fIsswoiDocItemID | 关联消耗记录明细 |
| fQty/fBaseQty | 申请数量（原单位/基本单位） |
