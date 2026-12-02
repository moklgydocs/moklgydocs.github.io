# 其他收发与报废 · 开发实现册

INV001_OtherReceipt ｜ INV002_OtherIssue ｜ INV019_ScrapIssue

![库存模块功能菜单](../../ERP模块菜单图片/库存模块.png)

![库存模块业务流程图](../../流程图/库存模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《其他收发与报废 · 业务与设计册》与《全局精髓与模块关联册》（库存模块收尾后产出）。

> 范围说明：本组涉及的"非生产领料申请单INV022（`InvIssReqMst`）""非生产退料申请单INV025（`InvRetReq`）"，本册只讲它们与本组三张单据之间的耦合接口（字段与回写方法），完整的申请单自身业务规则（审批链、额度控制）留给库存模块第四组《领料退料申请》专册。

## 1 数据实体与表结构

### 1.1 主表 T_InvD_DocMst_Inv（INV001/INV002/INV019三方共表）

三个Business项目各自在自己的.Model（或BusinessModel）文件夹下独立声明了一份C#实体类，类名不同（`INV001_OtherReceipt`/`INV002_OtherIssue`/`INV019_ScrapIssue`），但`[SugarTable]`特性都指向同一张物理表：

```csharp
// ZURU_ERP.Base.BusinessModel/INV/INV001/INV001_OtherReceipt.cs L11
[SugarTable("T_InvD_DocMst_Inv", "ZURU_ERP")]
public class INV001_OtherReceipt : OperateEntity { ... }

// Business/INV/INV019_ScrapIssue/INV019_ScrapIssue.Model/INV019_ScrapIssue.cs L10
[SugarTable("T_InvD_DocMst_Inv", "ZURU_ERP")]
public class INV019_ScrapIssue : OperateEntity { ... }
```

【伪代码提炼，逐字源码见ZURU_ERP.Base.BusinessModel\INV\INV001\INV001_OtherReceipt.cs全文】三类实体的落库字段基本一致（差异极小），关键字段：

| 字段 | 含义 | 落库/IsIgnore |
|------|------|----------------|
| fDocMstID | 主键 | 落库，自增 |
| fDocNo | 单据号 | 落库 |
| fTrType | 事务类型（RCT-OTH/ISS-OTH/ISS-SCR） | 落库，三方共表的判定字段 |
| fSubTrType | 其他入库/出库子类型 | 落库 |
| fCntSourceType | 来源类型（BYHAND/REQ） | 落库 |
| fCntSourceTypeName | 来源类型名称 | IsIgnore |
| fPlantID/fPlantCode/fPlantName | 工厂ID/编号/名称 | fPlantID落库，编号/名称IsIgnore |
| fPostingDate/fPostingYear/fPostingPeriod | 记账日期/会计年度/期间 | 落库 |
| fOthOrd/fOthOrdID | 来源申请单号/ID | 落库，REQ来源时指向INV022/INV025 |
| fLocID/fLocCode/fLocName | 仓库ID/编号/名称 | fLocID落库，编号/名称IsIgnore |
| fDepartID/fDepartCode/fDepartName | 部门ID/编号/名称 | fDepartID落库，编号/名称IsIgnore |
| fStatusCode/fStatus | 审核状态码/文本 | 落库 |
| fPostCode/fPost | 过账状态码/文本 | 落库 |
| fCommitCode/fCommit | 提交状态码/文本 | 落库 |
| fPostingID | 会计凭证ID | 落库 |
| fFunCode | 功能代码（硬编码INV01/INV19） | 落库 |
| fIsAutoPost | 自动过账标记 | IsIgnore，运行期系统参数计算结果 |
| fReqstnrID/fReqstnrName（仅INV001） | 入库人编号/姓名 | 落库 |

### 1.2 明细表 T_InvD_DocItem_Inv（三方共表，且跨模块被多处独立声明）

明细表同样三方共用物理表`T_InvD_DocItem_Inv`，但该表的C#类被至少8个不同的Business/BusinessModel项目独立声明了一份（INV001/INV002/INV003/INV005/INV006/INV019、SDM005、以及一份放在`DataSourceEvent\StockManagement`下的通用副本）——这不是"多个业务角色共用一张表"（那是范式6），而是"同一张表的C#表示因为项目间不互相引用，每个用到它的项目都各自复制一份类定义"，是本系统另一条与SDM004_SalesOrder、PurchaseRet.cs重复实体同类的架构惯例，二开时改字段必须同步改全部副本，否则运行期SqlSugar映射不会报错但字段可能对不上。

关键字段：

| 字段 | 含义 | 落库/IsIgnore |
|------|------|----------------|
| fDocItemID | 主键 | 落库 |
| fDocMstID | 关联主表ID | 落库 |
| fProdID/fProdRefID | 物料ID/物料定制ID | 落库 |
| fTrQtq/fTrScrQtq | 基本单位数量/录入单位数量 | 落库 |
| fBatchNo/fSerialNo | 批次号/序列号 | 落库 |
| fLocID/fLocationID | 仓库ID/仓位ID | 落库 |
| fOthOrd/fOthOrdID/fOthOrdItem/fOthOrdItemID | 来源申请单号/ID/行号/行ID | 落库，REQ来源时回指申请单明细行 |
| fSalesOrderNoInv/fSalesSeqNoInv | 关联销售订单号/行号 | 落库，INV019据此做计划模式校验 |
| fInvType | 库存类型 | 落库，默认"G" |
| fIsUpdAmt/fIsUpdQty | 价值更新/数量更新标识 | 落库，从物料类型估价表带出 |
| fProdPrice/fPricePer/fTrack | 物料单价/价格单位/计价方式（S标准/V移动加权） | 落库 |
| fInvAmt/fInvTrAmt/fInvSndAmt | 库存金额/交易货币金额/第二本位币金额 | 落库，`CalcAmt`方法计算 |

### 1.3 非生产领料/退料申请单相关实体（仅列耦合字段）

| 实体 | 表 | 与本组的耦合字段 |
|------|-----|-------------------|
| InvRetReq/InvRetReqItem | T_InvD_IssueReq_Master（推测同名系列，实际表名需在库存模块第四组核实） | fRetReqID/fRetReqDoc/fDocNo/fSelStockQty/fBaseSelStockQty/fStockQty/fBaseStockQty/fCloseCode |
| InvIssReqMst/InvIssReqItem | 同上系列 | fIssReqID/fIssReqNo/fDocNo/同上选单数/过账数字段 |
| T_InvD_IssueReq_AutoDoc | T_InvD_IssueReq_AutoDoc | fIssReqID（非生产领料申请ID）+fPPIssReqID/fPPIssReqNo（生产领料申请单ID/号）——命名"同步生产单据表"，本次重挖只确认了字段结构，未能在本组范围内追出具体调用点，标记为待库存/生产模块交叉专册核实的遗留问题，不在本册下定论。

## 2 生命周期与源码深读

### 2.1 INV001_OtherReceiptBusiness.Add（L75-97）

```
Add(entity)
  SetDefaultValue(明细, 主表)                          // 伪代码提炼，逐字源码见L78
  CheckMstData → CheckLstItem1                          // 校验主表+明细（含仓库/物料/批次/序列号/仓库MOQ/退料申请数量）
  _businessBase.Add(entity)                             // 落库
  若 fCntSourceType=="REQ" → UpdateRetReqData(Add)      // 回写退料申请单选单数
```

【伪代码提炼，逐字源码见L75-97】`[CusAction(nameof(AddAop))]`（L74）在INV001上是启用的（与INV002不同，见2.3）。

`CheckReqQty`（L1730-1765）逐字校验："来源类型=REQ时，按退料申请单行汇总入库数量，若汇总入库数量>申请数量"，错误消息原文（L1760）：

```
$"退料申请单: {item.fRetReqDoc}行: {item.fSeqNo}，入库数量: {trscrQty} 超过申请数量: {item.fQty}，请检查！"
```

### 2.2 INV001_OtherReceiptBusiness.Audit/AutoPost（L328-353、L493-530）

```
Audit(entity)
  GetEntity(entity)                                      // 重新查库补全明细
  CheckLocAndLocation                                     // 仓库/仓位校验
  isAutoPost = StockCommon.GetAutoPostStatus(fBukrs)      // 按公司查系统参数
  _businessBase.Audit(entity)
  若 isAutoPost==true → AutoPost(entity)                  // 链式触发过账，不等人工再点一次"过账"按钮
```

`AutoPost`内部严格分三段（L493-530）：`PostBefore`（仓库/期间/批次号生成/序列号校验/批次号重复检查）→`_businessBase.Post`（落库）→`PostAfter`（生成库存事务`StockCommon.UpdateStock`）→`UpdateRetReqData(Approved)`（REQ来源时回写申请单结案）。

### 2.3 INV002_OtherIssueBusiness.Add——CusAction特性被注释（L95-125）

```csharp
// L95
//[CusAction(nameof(AddAop))]
public virtual async Task<ApiResult> Add(INV002_OtherIssueDTO entity)
```

与INV001不同，INV002的Add**没有**启用AOP特性——但`Actions\AddAop.cs`文件本身依然存在于代码库里（需在二开指南里显式标注，避免被误当作生效代码阅读）。主流程逻辑（`CheckMstData`→`HandleMstData`→`HandleLstItem1`→`_businessBase.Add`→REQ来源回写）与INV001结构一致，只是全部手写在主方法里，没有借助AOP钩子。

### 2.4 INV002的"GetREQOrdItem"与"Picking"两个DoAction（L269-274）

```
DoAction(action, obj)
  "Mst||SwitchMstLocDataSource" → SwitchMstLocDataSource   // 主表仓库数据源切换
  "Item||SwitchItemLocDataSource" → SwitchItemLocDataSource // 明细仓库数据源切换
  "Mst||GetREQOrdItem" → GetReqOrderItems(dto)              // 从领料申请单选单，不落库
  "Picking" → PickingGoodsByHand(dto)                       // 按拣货规则（FIFO/LIFO/NOSUG）生成建议明细，不落库
  "StockDetailDataSource" → HandleStockDataSource           // 库存明细数据源
```

【伪代码提炼，逐字源码见L250-345附近，具体行号以GetReqOrderItems/PickingGoodsByHand方法体为准】"Picking"这个DoAction名字与销售出库单SDM005的"Picking"完全一致，是系统里"给一批待处理数据先算出建议库存分配方案，再交给人工确认"这一套设计的第三次出现（第一次SDM005、第二次未在本组之外核实过是否还有其他单据用同名机制，本册只确认INV002这一处）。

### 2.5 INV019_ScrapIssueBusiness.CheckSaleOrderPlanMode（L1826-1899）

核心判断逻辑逐字保留：

```csharp
// L1858-1863
var planModeList = new List<string> { "MTR", "MTO" };
var existSaleItem = saleOrderItemList.Where(x => planModeList.Contains(x.fPlanMode)).Any();
if (!existSaleItem)
{
    return ApiResult.Failed($"销售订单{item.fSalesOrderNoInv}不能按单管理库存，请检查！");
}
```

这条校验把库存报废和销售链已验证的"计划模式路由（MTO/MTS/MTR/MTP）决定库存池隔离"机制直接连了起来：只有MTO/MTR两种模式的销售订单行才允许被报废单引用，MTS/MTP（按库存/按计划生产，不锁定专属库存池）的订单行不允许。

### 2.6 三张单据重复实现的批次号生成逻辑（对比）

INV001的`GenBatchNo`（静态方法，L657-692）与INV019的批次号生成逻辑（内嵌在`PostBefore`，L435-466）逻辑几乎一致：按"物料+关联UID+生产日期+到期日期"分组，组内第一次遇到未生成批次号的行就生成一个新批次号（`系统参数前缀+yyyyMMddHHmmss+6位序号`），同组其余行复用同一批次号。两处独立实现，不是共享方法调用，改一处不会同步另一处。

## 3 转单机制

### 3.1 INV025退料申请单 → INV001其他入库单

`GetRetOrderItems`（`INV001_OtherReceiptBusiness.cs` L886-992）转单条件（伪代码提炼）：

```
GetRetOrderItems(dto)
  查InvRetReq: fRetReqID或fRetReqDoc匹配 且 fStatusCode==已审核 且 fCloseCode==0 且 fDocNo为空   // 已审批、未结案、未被其他单据执行过
  查InvRetReqItem明细
  逐行校验：
    T_Pub_Prod_Stock（物料+工厂，fEnable=1）存在 → 否则提示"未维护仓库数据或未启用"
    若物料价值更新标识=1：T_Pub_Prod_Final（物料+工厂，fEnable=1）存在 → 否则提示"未维护财务数据或未启用"
  校验通过的行 → 映射成T_InvD_DocItem_Inv草稿（不落库）
```

字段映射表（申请单明细 → 执行单明细）：

| 申请单明细字段 | 执行单明细字段 |
|----------------|----------------|
| fRetReqID | fOthOrdID |
| fRetReqDoc（主表） | fOthOrd |
| fSeqNo | fOthOrdItem |
| fRetReqItemID | fOthOrdItemID |
| fQty | fTrQtq/fTrScrQtq（按单位换算） |
| fSalesOrderID/fSalesOrderNo/fSalesSeqNo | fSalesOrderID/fSalesOrderNoInv/fSalesSeqNoInv |

### 3.2 INV022领料申请单 → INV002其他出库单

结构与3.1对称，方法为`GetRequestDetailsAsync`/`HandleReturnData`（`INV002_OtherIssueBusiness.cs` L544起），额外多一步`PickingGoodsByHand`按拣货规则对选中的申请明细做库存分配建议（FIFO/LIFO/NOSUG，具体算法本册不展开，留给领料退料申请专册）。

## 4 审核联动全景

| 单据 | Audit联动 | 启停状态 |
|------|-----------|----------|
| INV001 | isAutoPost为真时链式Post；REQ来源时回写申请单选单数（Add/Update阶段已做，Audit阶段不重复） | 活跃 |
| INV002 | 同INV001结构 | 活跃 |
| INV019 | isAutoPost为真时链式Post | 活跃 |
| 三方共有 | UnAudit仅做会计期间校验，无级联撤销申请单回写（回写发生在Delete/UnPost，不在UnAudit） | 活跃 |

## 5 Controller与DoAction端点表

| 单据 | Controller自定义端点 | 内部对应DoAction/方法 |
|------|----------------------|------------------------|
| INV001 | `GetReqOrderItems`（HttpPost） | `GetRetOrderItems`，即`"Mst||GetREQOrdItem"` |
| INV002 | 至少含选单/拣货相关端点（未在本组逐一列出Controller文件全部端点，二开时以`INV002_OtherIssueController.cs`实际路由为准） | `"Mst||GetREQOrdItem"`/`"Picking"`/`"Mst\|\|SwitchMstLocDataSource"`/`"Item\|\|SwitchItemLocDataSource"`/`"StockDetailDataSource"` |
| INV019 | 未覆写`DoAction`，说明没有自定义业务端点，全部走通用CRUD | 无 |
| 三方共有 | Add/Update/Delete/Audit/UnAudit/Post/UnPost/Close/UnClose/CommonQuery/Import/Export 走框架统一路由 | `business.DoAction(actionName, entity)`反射分发 |

## 6 二开指南

**扩展点清单**：
- 新增其他收发子类型：只需扩展`fSubTrType`枚举值和对应校验分支，不需要新建单据（三方共表设计的直接收益）。
- 新增申请单来源类型：`fCntSourceType`目前只有`BYHAND`/`REQ`两种，扩展第三种来源（如"生产领料反冲触发的其他出库"）需要同步在Add/Update/Delete/Post/UnPost五处添加对应分支，不能只改一处。

**开发约束（铁律）**：
1. **禁止直接修改`Actions\AddAop.cs`/`PostAop.cs`/`UnPostAop.cs`（INV001的Post/UnPost、INV002的Add/Post/UnPost）指望它生效**——对应的`[CusAction]`特性已被注释，这些类当前是孤儿代码，修改它们不会被主流程调用。真正生效的逻辑在主Business文件的`PostBefore`/`PostAfter`/`AutoPost`等私有方法里。
2. **修改`T_InvD_DocItem_Inv`字段时必须同步至少8处独立声明的C#类副本**（见1.2），不能只改一处就认为全系统生效。
3. **回写申请单的五个动作（Add/Update/Delete/Post/UnPost）必须成对维护**——新增一种执行单据状态变化，必须同时想清楚对应的申请单字段要怎么变，否则会出现申请单显示的进度和实物不一致。

## 7 技术风险

- **AOP特性注释+逻辑内联复制**：见2.3、二开铁律1，孤儿代码文件长期存在会误导后续维护者。
- **NOLOCK脏读**：本组所有查询默认`With(SqlWith.NoLock)`，高并发下同一物料同时被多张其他收发单操作时，库存数量校验读到的可能是脏数据，理论上存在校验通过但实际库存不足的窗口期。
- **精度**：`CalcAmt`方法（INV019 L1618-1672）在计算第二本位币金额时，若汇率未维护会直接抛`BusinessException`，是三张单据里唯一会在过账链路中主动抛异常而不是走`ApiResult.Failed`返回的地方，二开时要注意异常处理层是否会正确捕获并转换成前端可读的错误提示。
- **T_InvD_DocItem_Inv宽表**：一张明细表承载了入库/出库/报废/调拨/盘点等多种业务的字段（fProdPrice、fSalesOrderNoInv、fOthOrd等在不同业务下含义交叠），字段复用程度高，新增字段前必须搜索全部使用该表的Business项目，确认不会引入歧义。

## 8 跨模块影响点

- 本组字段/状态变更会波及**INV022/INV025非生产领料退料申请单**（库存模块第四组）——执行单据的Add/Update/Delete/Post/UnPost五个动作都会反向回写申请单，改动执行单据的这五个方法前必须先确认对应申请单侧的回写逻辑是否也要同步改。
- INV019的销售订单联动校验波及**SDM004销售订单**的`fPlanMode`字段——若销售链未来调整计划模式枚举值或校验规则，本组的`CheckSaleOrderPlanMode`要同步核对。
- `T_InvD_IssueReq_AutoDoc`表结构暗示与**PPM生产领料**存在关联（"同步生产单据表"），具体调用点本册未能追出，留给生产模块或库存模块后续专册核实——不确定的地方本册如实标注，不假装已经查清楚。

对应《全局精髓与模块关联册》条目：物理表按业务语义复用（第五次出现，三方共表，比此前任何一次都更彻底——不止一对，是三方）、"判断启用/停用必须穷举全部调用点"的新变体（AOP特性注释）、单据/表结构跨项目重复声明的架构惯例（库存模块收尾后填入具体编号）。

## 附录：实体速查表

### T_InvD_DocMst_Inv（三方共表，字段以INV001实体类为基准，INV002/INV019个别字段名可能有细微差异）

fDocMstID、fDocNo、fTrType、fValueDisp(IsIgnore)、fSubTrType、fCntSourceType、fCntSourceTypeName(IsIgnore)、fAuxTypeName(IsIgnore)、fPlantID、fPlantCode(IsIgnore)、fPlantName(IsIgnore)、fPostingDate、fOthOrd、fOthOrdID、fPostingYear、fPostingPeriod、fPost、fLocID、fLocCode(IsIgnore)、fLocName(IsIgnore)、fSourceSys、fBukrs、fDepartID、fDepartCode(IsIgnore)、fDepartName(IsIgnore)、fStatusCode、fStatus、fReason、fRemark、fPostingID、fFunCode、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate、fApproverID、fApprover、fAppDate、fPostID、fPostNa、fPostCode、fPostDate、fCommitCode、fCommit、fCommitID、fCommitNa、fCommitDate、fIsAutoPost(IsIgnore)、fReqstnrID（INV001特有）、fReqstnrCode(IsIgnore，INV001特有)、fReqstnrName（INV001特有）。

### T_InvD_DocItem_Inv（跨项目重复声明，字段以本组三方使用到的为基准）

fDocItemID、fDocMstID、fProdID、fProdRefID、fProdCode、fXProdCode、fProdName/fProdDesc（含中英文版本）、fTrQtq、fTrScrQtq、fBatchNo、fSerialNo、fIsBatch、fIsChkValid、fIsNeedSN、fLocID、fLocationID、fPlantID、fOthOrd、fOthOrdID、fOthOrdItem、fOthOrdItemID、fSalesOrderID、fSalesOrderNoInv、fSalesSeqNoInv、fRefCode、fWOrderID、fWOrderNo、fWOrderSeqNo、fInvType、fIsUpdAmt、fIsUpdQty、fProdPrice、fPricePer、fTrack、fInvAmt、fInvTrAmt、fInvSndAmt、fCurrCode、fSndCurrCode、fTrCurrCode、fCurrRate、fSndCurrRate、fDocItemNo、fItemSeqNo、fPrecision、fRemark、fShowMsg(IsIgnore)、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate、originDic(IsIgnore，转单/复制场景用)。
