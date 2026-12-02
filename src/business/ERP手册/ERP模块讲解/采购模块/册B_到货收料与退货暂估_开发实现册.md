# 到货收料与退货暂估 · 开发实现册

PUM008_ArriveOrder ｜ PUM005_PurReceive ｜ PUM014_PurReturn ｜ PUM006_PurchaseRet

![采购模块功能菜单](../../ERP模块菜单图片/采购模块.png)

![采购模块业务流程图](../../流程图/采购模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《到货收料与退货暂估 · 业务与设计册》与《全局精髓与模块关联册》（采购链收尾后产出）。

> 范围说明：`PUM008_ArriveOrder.Business/Agent/`目录下还有一套OCR识别送货单/AI辅助生成到货单的实验性功能（`GoodsReceiptAgentDefinition.cs`、`LlmPurchaseOrderSubmission.cs`、`Agent/Tools/*`），全仓库搜索确认它只被自己的单元测试`ZURU_ERP.UnitTest/.../GoodsReceiptAgentDefinitionTest.cs`引用，没有任何Controller端点或DI注册接入主流程，本册不展开，仅在6.4提一句。

## 1 数据实体与表结构

### 1.1 PUM008验收单：`T_PUD_Arrive_Order`（主表）/ `T_PUD_Arrive_Order_Item`（明细）

主表落库字段（节选，完整清单见附录）：`fPArvBillID`(PK)、`fPArvBillCode`、`fPArvDate`、`fBukrs`、`fPlantID`、`fQaDepartID`、`fQaUserID`、`fPrDepartID`、`fPuTypID`、`fVdrID`、`fBuyerID`、`fPurDepartID`、`fTermsID`、`fTotalQty`、`fSourceNo`、`fPoSrcType`、`fStatusCode`、`fCloseCode`、`fCommitCode`。IsIgnore计算字段（不落库，查询时临时拼装）：`fBukName`、`fPlantCode`、`fPlantName`、`fQaDepartCode/Name`、`fVdrCode/Name`、`fBuyerCode/Name`、`fPurDepartCode/Name`、`fTermsCode/Name`、`fIsPricing`。

明细落库字段（节选）：`fPArvItemID`(PK)、`fPArvBillID`、`fSeqNo`、`fPoItemID`、`fProdID`、`fProdCode`、`fQty`、`fEligQty`、`fNoteligQty`、`fWastNum`、`fWastNote`、`fLocID`、`fPrddate`、`fShldate`、`fExpDate`、`fAccumStoreNum`、`fAccumPlanBackArrvNum`、`fVdrProdCode`、`fCloseCode`、`fWoQcNo`、`fIsGenPren`、`fQCAprvDate`。IsIgnore字段：`fLocCode/Name`、`fLocationCode`、`fPurTypeCode`、`fNotPricingFiled`、`fQcKindCode`、`fIsUpdAmt`、`fIsUpdQty`、`fTaxDesc`。

### 1.2 PUM005入库单：`T_InvD_DocMst_PU`（主表）/ `T_InvD_DocItem_PU`（明细）

主表落库字段（节选）：`fDocMstID`(PK)、`fDocNo`、`fPlantID`、`fBukrs`、`fVdrID`、`fTermsCode`、`fBuyerID`、`fDepartID`、`fPostingDate`、`fCurrCode`、`fCurrRate`、`fLocID`、`fCntSourceType`、`fTrType`、`fStatusCode`、`fPostCode`、`fIsAP`、`fIsAuClose`、`fPostingID`、`fAPCode`、`fSubTrType`、`fPostingYear/Period`、`fCommitCode`、`fPickingRules`、`fPoBillCode`、`fPArvBillCode`、`fTargetNo`。IsIgnore字段：`fPlantCode/Name`、`fBukName`、`fVdrCode/Name`、`fLocCode/Name`、`fIsLocation`、`fCntSourceTypeDesc`、`fTrTypeDesc`、`fReceivePostID/Na`。

明细字段绝大多数标记`[SugarColumn(IsIgnore = true)]`——这一点本身是个重要事实：入库单明细上的物料名称、数量、单位、供应商物料信息**几乎全部是IsIgnore临时字段**，真正落库的核心是`fDocItemID`(PK)、`fDocMstID`、`fPoBillID`/`fPoItemID`（回指订单）、`fOthOrdID`/`fOthOrdItemID`（回指验收单）、`fTrType`、`fTrQtq`/`fTrScrQtq`（基本单位/录入单位数量）、`fProdPrice`、`fInvAmt`（库存金额，即暂估金额）、`fPrice`/`fNetPrice`/`fTaxRate`、`fBatchNo`、`fSerialNo`、`fSalesOrderNoInv`/`fSalesSeqNoInv`（销售订单库存隔离键）。物料编号/名称等展示字段每次都从`T_Pub_Prod_Base`联查，不是自己冗余存一份。

### 1.3 PUM014退货通知单：`T_PUD_Purchase_Return`（主表）/ `PurReturnItem`（明细，同命名空间）

主表落库字段（节选）：`fPoReBillID`(PK)、`fPoReBillCode`、`fPoReDate`、`fBukrs`、`fVdrID`、`fPlantID`、`fPrDepartID`、`fQEDepartID`、`fPurDepartID`、`fBuyerID`、`fSQEID`、`fTotalastNum`（字段名本身有笔误，应为fTotalLastNum一类拼写，源码就是这样落库的）、`fPuTypeID`、`fSourceNo`、`fStatusCode`、`fCloseCode`、`fCommitCode`、`fToAccountID`、`fIsTransfer`、`fTranStatus`、`fTargetNo`、`fPoSrcType`、`fPArvBillID`（回指验收单）。

### 1.4 PUM006退货单：`T_InvD_DocMst_PU`（主表）/ `T_InvD_DocItem_PU`（明细）——**与PUM005共表**

【反直觉点】PUM006和PUM005的`[SugarTable]`特性指向完全相同的物理表名，两者是同一张库存出入库单据表按`fTrType`区分方向的两个业务视图，不是各自独立建表。主表在PUM006场景下额外使用`fIsAutoPost`（IsIgnore，系统参数驱动的自动过账标记）。明细在PUM006场景下额外使用的落库字段：`fReturnType`（退货类别，注释与实际取值不完全同步，见册A 2.10）、`fRetQty`/`fTrScrQtq`（退货数量）、`fRetReason`、`fOthOrdID`/`fOthOrdItemID`（回指退货通知单）。

## 2 生命周期与源码深读

### 2.1 PUM008验收单Audit：四联动的真实调用序列

`PUM008_ArriveOrderBusiness.cs` L851-1016。核心校验顺序：`CheckMst`→`CheckLocWhenAudit`（L1018，仓库/仓位是否为空，按系统参数`IsAutoGenPUInvDoc`分组校验，价值更新不数量更新的物料类型跳过校验）→`CheckItemPurType`（L1114，主表与明细采购业务类型的委外/内部采购一致性校验，错误消息原文"细表第{行号}行的采购业务类型不可用，请修改为非委外或非内部采购的业务类型"）→`CheckLstItems`→`_businessBase.Audit(entity)`基础审核。

基础审核成功后（L886起）：

```
①质检单联动（L888-904）
  fConfig = 查T_Sys_Config取PUAutoQCOrder
  若 fConfig.fContVal == "1" → 调用TransOrderQC(entity, false)

②退货通知单联动（L905-998）
  lstItem1 = 明细中fNoteligQty>0的行
  若 count>0：
    组装PUM014_PurReturn.PurReturnMst/PurReturnItem
      fPoSrcType="60"（字符串，禁止修改的判定依据）
      fReturnType=3（不合格退货，注意与实体注释"1/2"两个枚举值不一致）
      fSQE/fSQECode/fSQEID = 当前审核人
      fQEDepart* = 当前用户所属部门
    通过IBusinessProvider动态获取PUM014业务实例 → Add
    若配置IsAutoGenPUInvDoc==1 → 再Audit这张退货通知单
    回写T_PUD_Arrive_Order_Item.fIsGenPren=true（防重复生成）

③④入库单联动（L999-1013）
  fConVal = 查系统参数IsAutoGenPUInvDoc
  若 int.Parse(fConVal) >= 1 → 调用TransferPurReceive(entity, PUAutoQCOrderFlag)
    内部：GeneratePurReceive组装入库单DTO → _recBiz.Add
          若 fConVal精确等于1（不是>=1）→ _recBiz.Audit（L3169-3176）
```

【伪代码提炼，逐字源码见L3210-3300】`GeneratePurReceive`核心过滤与赋值：

```
GeneratePurReceive(model, PUAutoQCOrderFlag)
  遍历 model.lstItem1
    若 item.fEligQty <= 0 → 跳过（不合格/零数量不生成入库行）
    若 PUAutoQCOrderFlag=="1" 且 该物料fQcKindCode != "10" → 跳过（非免检物料等质检结论）
    否则 → 组装PUM005_PurReceiveItem，回填fPoBillID/fPoItemID/fOthOrdID(验收单)/单价/税率/供应商物料信息
  recMst.fTrType = 委外(fIsWw) ? "RCT-SUBP" : "RCT-PO"
  返回 PUM005_PurReceiveDTO
```

业务翻译：验收审核这一个动作，按四个独立的系统参数位组合出"只留痕/生成不审/生成即审"多种组合，四联动不是四个平行开关，②是无条件业务规则，①③④才是参数化的。

### 2.2 PUM005入库单Post：不止"六步"，是十个区段的顺序执行

`PUM005_PurReceiveBusiness.cs` L550-758。真实区段顺序（比历史事实库记录的"六步"更细）：

```
Post(entity)
  CheckPostingDate（记账日期校验）
  若fTrType含"RCT-SUBP" → 查找同源ISS-SUB反冲单，备用
  CheckWarehouseData（非ISS类型才校验仓库）
  CheckNotOutInAttr
  若非ISS → AutoBatchNo（自动生成批次号）
  若含ISS → CheckStoreQty（库存数量校验）
  CheckSerialNo（序列号校验，oper=ISS方向为-1否则+1）
  若非ISS：
    保存明细fBatchNo
    UpPOItemNum(dto,"fAccumStoreNum") → 回写采购订单明细累计入库量
    若来源POAO → UpAOItemQty(dto,"fAccumStoreNum") → 回写验收单明细累计入库量
    AutoClose（累计入库达标自动结案判定）
  否则（ISS倒冲）：UpOSItemNum（更新委外明细）
  _businessBase.Post(dto)                        ← 真正的过账动作
  SendArrivedGoodsWxMsg（企业微信"到料通知"）
  若fTrType含"RCT-SUBP"且存在反冲单 → 递归Post(IssDto)（联动过账反冲单）
  UpdatePostUser
  生成库存事务：_stockCommon.UpdateStock(...)    ← 交由INV模块共享逻辑写交易历史
  若fTrType含"RCT" → GenerateAPBill(docMstId)     ← 暂估应付单生成+自动审核，见2.3
  若fTrType含"RCT" → 更新物料默认仓库/仓位（受IsUpdtDftLocInPuRpt参数控制）
  若fTrType含"RCT" → 处理超MOQ生成调拨单（受fIsMOQOverQtyPublic+IsWWRCTMoqTr两个参数联合控制）
```

业务翻译：入库单的Post不是一次简单的"改状态+写库存"，它同时承担了三件跨模块的事——回写采购订单/验收单累计数、生成暂估应付单、必要时生成调拨单——全部在一次事务性调用里顺序完成，任何一步失败都会中断后续步骤（大量`throw new Exception`直接冒泡）。

### 2.3 GenerateAPBill：暂估应付单是怎么长出来的

`PUM005_PurReceiveBusiness.cs` L2056-2295（约240行）。

```
GenerateAPBill(docMstId)
  docMst.Adapt<APM008_APBill>() 生成应付单主表壳子
  若fTrType in (RCT-PO,RCT-SUBP) → fAPBillType="AP"，fAPSrcType="20"
  若fTrType in (ISS-PO,ISS-SUBP) → fAPBillType="AP-RET"，fAPSrcType="30"
  fSourceNo = 入库单号；金额字段全部清零，逐行累加
  遍历docItems → 组装T_APD_APBill_Item：
    fCostPrice=item.fProdPrice，fCostAmt=item.fInvAmt（暂估单价/金额直接取自入库单明细）
    fPrice/fNetAmt/fTaxRate 原样搬运
    fRmanQty/fRmnAmt等"剩余未核销"字段 = 入库单本行原始数量/金额（核销从0开始）
  _arbillBizBase.Add(dtoAPBill)
  _arbillBizBase.Audit(dtoAPBill)                ← 生成后立即自动审核，无人工复核
  docMst.fIsAP = true（回写，防止重复生成）
```

业务翻译：暂估应付单的单价直接来自入库单明细的`fProdPrice`（即入库时点的采购价），这条链路上没有任何"取最新价格"或"人工确认价格"的步骤——入库单单价错，暂估应付单跟着错，只能靠后续PUM021结算阶段的红蓝回冲纠正，不能在这一步拦截。

### 2.4 PUM014退货通知单Audit：转单方法留着，调用被砍了

`PUM014_PurReturnBusiness.cs` L152-166：

```csharp
public async Task<ApiResult> Audit(PUM014_PurReturnDTO entity)
{
    var result = await _businessBase.Audit(entity);
    if (!result.success) { return result; }
    // 审核生成采购退货单
    //result = await GeneratePurRetOrder(entity);
    //if (!result.success) { return result; }
    return result;
}
```

`GeneratePurRetOrder`（L173-193）、`HandleTransRetOrder`（L197-215）、`PrepareDataAsync`（L220-322，并行查询供应商/订单/物料/工厂/库存七张表）、`BuildPurchaseRetMaster`/`BuildPurchaseRetItems`（L327起）这一整套约250行的转单实现完整保留在文件里，语法完全正确，可以编译，**只是Audit方法体里对它的调用被注释掉了**。这不是半成品代码，是"曾经上线过、后来被下掉"或者"写完还没接的功能"，具体哪种无法从代码本身判断，只能确认现状：当前系统里这条路径完全不可达。

### 2.5 PUM006退货单Post：与PUM005结构镜像，方向相反

`PUM006_PurchaseRetBusiness.cs` L2110-2174：

```
Post(entity)
  CheckStockQty（库存数量校验，防止退货数量超过实际库存）
  CheckSerialNo
  CheckWareHouse
  _stockCommon.UpdateStock(...)（生成负向库存事务）
  UpPOItemNum(dto,1)（回写采购订单，注意参数含义与PUM005方向相反）
  若fCntSourceType=="PORO" → UpPOROItemQty（专门回写退货通知单来源场景）
  GenerateAPBill(docMstId)（同PUM005机制，生成fAPBillType="AP-RET"红字暂估应付并自动审核，L3310起）
  _businessBase.Post(entity)
  若成功：
    UpdateAccumBackArrvNum（回写验收单明细fAccumBackArrvNum）
    GenSaleRetOrder（生成销售侧退货单——公司间购销场景的又一处跨模块联动，机制与PUM004的CreatePuOrderAsync同属"公司间购销"体系，具体实现留给委外/公司间购销专题延展，不在本册展开）
```

### 2.6 PUM006 Audit前置校验：真实错误消息与查询逻辑

`CheckOthOrdPostingDate`（L1894-1975）。当来源类型属于PO/PORO集合时，分别汇总：`T_InvD_DocItem_PU`中`fTrType∈(RCT-PO,RCT-SUBP)`且`fPostCode=30`、记账日期≤本次退货记账日期的历史入库量；`fTrType∈(ISS-PO,ISS-SUBP)`且`fStatusCode=20`、记账日期≤本次的历史退货量。若`历史入库量-历史退货量-本次退货量<0`，拦截，错误消息原文（带占位符）：

`"{记账日期}前采购订单{订单号}行{行号}退货数量超过入库数量，请修改记账日期或使用供应商相关的其他出库单"`

来源类型为`PORC`（直接对入库单退货）时，校验退货记账日期不能早于对应入库单的记账日期，错误消息原文："当前记账日期:{记账日期}不能小于入库单{入库单号} 的记账日期，请检查!"

## 3 转单机制

| 上游→下游 | 触发方式 | 关键条件 | 字段映射要点 |
|-----------|----------|----------|--------------|
| PUM004订单→PUM008验收单 | 手工转单（Controller `TransOrderToArrive`） | 见《采购订单》册转单SQL：`fCloseCode=0 AND fQty+fAccmReplenishmentNum>fAccumArrvNum+fAccumWastNum` | 订单行→验收单行，价格/税率原样带出 |
| PUM008验收单→PUM014退货通知单 | 审核自动生成（无需触发条件，`fNoteligQty>0`即触发） | 不合格数量>0 | `fPoSrcType="60"`固定写入，退货原因取自`fWastNote` |
| PUM008验收单→PUM005入库单 | 审核自动生成 | 系统参数`IsAutoGenPUInvDoc≥1` | 仅`fEligQty>0`的行参与，委外/普通采购决定`fTrType` |
| PUM014退货通知单→PUM006退货单 | **设计了自动生成，调用已注释，当前只能手工新增** | （死代码路径，条件为`fPoSrcType=="50"`且系统参数`IsAutoGenPURETInvDoc`开启，但不可达） | `BuildPurchaseRetItems`按原设计会做单位精度换算与仓位继承，现状用不上 |

## 4 审核联动全景

| 单据 | 审核联动动作 | 启停状态 |
|------|--------------|----------|
| PUM008验收单 | 生成质检单 | 启用（受`PUAutoQCOrder`参数控制） |
| PUM008验收单 | 生成退货通知单 | 启用（无条件，业务规则强制） |
| PUM008验收单 | 生成/自动审核入库单 | 启用（受`IsAutoGenPUInvDoc`参数控制，1=生成并自动审核，2=只生成） |
| PUM005入库单 | Post时生成暂估应付单并自动审核 | 启用（`fTrType`含RCT才触发） |
| PUM005入库单 | Post时联动过账委外反冲单 | 启用（`fTrType`含RCT-SUBP才触发） |
| PUM005入库单 | 审核后自动过账 | 启用（受`IsAutoUnAudit`系统参数控制，变量命名与实际语义相反，见7.3） |
| PUM014退货通知单 | 审核生成PUM006退货单 | **停用（调用被注释，方法体保留）** |
| PUM006退货单 | Post时生成暂估红字应付单并自动审核 | 启用 |
| PUM006退货单 | Post时生成销售侧退货单（公司间购销） | 启用（具体触发条件未在本册深挖，标记为跨模块延展点） |
| PUM006退货单 | 审核后自动过账 | 启用（受系统参数`GetAutoPostStatus`控制） |

## 5 Controller与DoAction端点表

| 单据 | 端点 | 业务含义 |
|------|------|----------|
| PUM008 | `TransOrderToArrive` | 采购订单转验收单 |
| PUM008 | `HandelSelectProd` | 选料弹窗数据源 |
| PUM008 | `GetAmt` | 金额重算 |
| PUM008 | `CollectDrawing` | 图纸领用次数采集 |
| PUM008 | `TransOrderQuery` | 转单可选数据查询 |
| PUM008 | `TransOrderQC` | 手动触发生成质检单（与审核自动联动共用同一方法） |
| PUM008 | `GensubsDoc`/`AutoGensubsDoc` | 委外相关子单据生成（手动/自动两种入口） |
| PUM005 | `GetPODataSource`/`GetAODataSource` | 按采购订单/验收单查可入库数据源 |
| PUM005 | `GetBatchDataSource`/`GetSerialDataSource` | 批次/序列号选择数据源 |
| PUM005 | `Picking` | 拣货请求 |
| PUM005 | `CalcMustBackFlushQty` | 计算必须倒冲的数量（委外场景） |
| PUM005 | `GetPOBillDataSource`/`GetAOBillDataSource` | 按订单/验收单主表维度查数据源 |
| PUM014 | `TransferOrder` | 转单入口（不是Audit联动，是独立手工端点） |
| PUM014 | `GetBatchNoBySN` | 按序列号反查批次号 |
| PUM006 | `GetPODataSource`/`GetPORODataSource`/`GetPORCDataSource` | 三种来源类型（订单/退货通知单/入库单）各自的可退货数据源查询 |
| PUM006 | `GenerateAPBill` | **暴露为独立端点，可以在Post流程之外手动触发生成应付单**（L3792），是本册发现的又一处"自动机制之外还留了手动入口"的设计 |
| PUM006 | `GetBatchDataSource`/`GetSerDataSource`/`GetBatchLocateDataSource`/`GetSerLocateDataSource`/`GetAnyLocationFromInv` | 批次/序列号/仓位定位系列查询 |

## 6 二开指南

1. **扩展点**：`GenerateAPBill`在PUM005和PUM006里各有一份几乎相同的实现（字段映射逐行重复），是明显的重复代码，二次开发如需调整暂估应付单生成规则，必须两处同步修改，否则入库和退货侧的暂估口径会分裂。
2. **扩展点**：PUM014的转单方法`GeneratePurRetOrder`已经写好但未接入，若未来要重新启用"通知即执行"的自动化，只需取消Audit方法里的注释并验证系统参数`IsAutoGenPURETInvDoc`的配置项是否还存在，不需要重新开发。
3. **开发约束（铁律）**：任何在PUM005/PUM006表上做的查询都必须显式带`fTrType`过滤，因为两张业务单据共用同一张物理表，遗漏这个过滤条件会把入库记录和退货记录混在一起统计。
4. **扩展点（一句话带过）**：`PUM008_ArriveOrder.Business/Agent/`目录下有一套OCR辅助录入的实验性功能，未接入主流程，本册不展开。

## 7 技术风险

1. **NOLOCK脏读**：PUM006的`CheckOthOrdPostingDate`大量使用`With(SqlWith.NoLock)`聚合历史入库/退货数量再做超发判断，高并发下存在脏读窗口——两张并发提交的退货单可能同时读到未过账的中间态，都通过校验，导致实际超发。
2. **重复代码**：`GenerateAPBill`在PUM005/PUM006各存一份（见6.1），字段映射逻辑高度相似但没有抽取公共方法。
3. **资源键跨模块复用**：PUM005 UnAudit的"已过账不可反审核"错误消息取自资源键`SD_HasPostedCannotReview`（SD前缀本属销售模块本地化资源），是历史遗留的资源共享，功能上不影响，但排查国际化问题时容易被误导去销售模块找错误源头。
4. **变量命名与语义相反**：`PUM005Common.IsAutoUnAudit`方法名带"UnAudit"，但实际返回值被用来判断"审核后是否自动过账"（`isUnAudit`为真时执行`Post`），命名和用途完全不对应，阅读代码时容易理解反。
5. **精度处理**：入库单/退货单金额字段区分原币(TrAmt)/本币(Amt)/第二本币(SndAmt)三套精度，GenerateAPBill组装应付单时逐行累加，若中间任何一步舍入模式不一致，会导致主表汇总金额与明细金额合计存在尾差。

## 8 跨模块影响点

- **对PUM004采购订单**：入库单Post回写`fAccumStoreNum`、退货单Post回写`fAccumBackArrvNum`，两个字段共同决定订单行是否达到自动结案条件；影响范围详见《采购订单》册第9章。
- **对APM应付模块**：入库单/退货单Post自动生成并自动审核APM008应付单（暂估），后续PUM021结算阶段的红蓝回冲机制专门处理这批暂估应付的核销与冲回，见《对账开票与结算》册。
- **对QMM质量模块**：验收单审核联动生成的质检单是QMM模块的入口单据之一，质检结论回写`fWoQcNo`/`fQCAprvDate`到验收单明细。
- **对INV库存模块**：入库单/退货单Post调用`_stockCommon.UpdateStock`写入库存交易历史，十维库存键校验的完整规则属于INV模块共享逻辑，本册只描述调用点不重复展开。
- **对委外/公司间购销体系**：入库单联动过账反冲单、退货单联动生成销售侧退货单，两处均标记为跨模块延展点，留给委外采购专册与公司间购销机制专题深挖。

对应《全局精髓与模块关联册》条目：暂估机制、回写机制、Actions生命周期、"设计了但没接入"的断链模式（采购链收尾后填入具体编号）。

## 附录 实体速查表

### T_PUD_Arrive_Order（PUM008主表）全字段

fPArvBillID(PK) / fPArvBillCode / fPArvDate / fBukrs / fBukName(IsIgnore) / fPlantID / fPlantCode(IsIgnore) / fPlantName(IsIgnore) / fFileFromPath / fFileToPath / fQaDepartID / fQaDepartCode(IsIgnore) / fQaDepartName(IsIgnore) / fRequestBuyerID / fQaUserID / fQaUserCode(IsIgnore) / fQaUserName(IsIgnore) / fPrDepartID / fPrDepartCode(IsIgnore) / fPrDepartName(IsIgnore) / fPuTypID / fPuTypCode(IsIgnore) / fPuTypName(IsIgnore) / fVdrID / fVdrCode(IsIgnore) / fVdrName(IsIgnore) / fBuyerID / fBuyerCode(IsIgnore) / fBuyerName(IsIgnore) / fPurDepartID / fPurDepartCode(IsIgnore) / fPurDepartName(IsIgnore) / fTermsID / fTermsCode(IsIgnore) / fTermsName(IsIgnore) / fTotalQty / fRemark / fIsArchived / fArchivedNote / fIsStamped / fPrintCount / fAttach / fAttachNumber / fRecordID / fBankAccNo(IsIgnore) / fAuxItemID / fAuxTypeID / fCurrCode / fCurrRate / fSndCurrRate / fIsPricing(IsIgnore) / fReceiverID / fReceiverCode(IsIgnore) / fReceiverName / fSourceNo / fSoSrcType[Obsolete] / fPoSrcType / fValueDisp(IsIgnore) / fIsCancel / fCancelNote / fOrderAffirm / fAffirmManID / fFileGetFrq / fStatus / fStatusCode / fCloseCode / fClose / fCommitCode / fCommit / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate / fCommitID / fCommitNa / fCommitDate / fApproverID / fApprover / fAppDate / fCloseID / fCloseNa / fCloseDate / fReceivePostID(IsIgnore) / fReceivePostNa(IsIgnore) / fGenLock

### T_PUD_Arrive_Order_Item（PUM008明细）全字段

fSeqNo / fPoBillCode(IsIgnore) / fSourceOrderSeqNo / fPoBillID(IsIgnore) / fPoItemID / fServiceConfirmItemID / fMTypeID / fMTypeName / fKindID / fProdID / fProdCode / fProdName / fProdName_En / fProdDesc / fProdSpec / fProdDesc_En / fUnitCode / fIsGifts / fBaseQty / fQty / fEligQty / fNoteligQty / fWastNum / fWastNote / fLocID / fLocCode(IsIgnore) / fLocName(IsIgnore) / fLocationID / fLocationCode(IsIgnore) / fRefUID / fRefCode / fVdrBatchNo / fPrddate / fShldate / fExpDate / fAccumStoreNum / fAccumPlanBackArrvNum / fVdrProdCode / fVdrProdName / fVdrProdName_En / fVdrProdDesc / fVdrProdDesc_En / fVdrProdSpec / fVdrProdSpecPara / fItemRemark / fCloseCode / fClose / fCloseID / fCloseNa / fCloseDate / fPArvItemID(PK) / fPArvBillID / fSourceNo / fTransQty / fOverQty / fSerialNo / fBaseUnitQty / fUnitQty / fBasePrice / fBaseNetPrice / fBasePurPrice / fBaseNetPurPrice / fPricePer / fTaxRate / fTaxCode / fTaxDesc(IsIgnore) / fTrAmt / fNetTrAmt / fTaxTrAmt / fAmt / fNetAmt / fTaxAmt / fSndAmt / fNetSndAmt / fTaxSndAmt / fSalesOrderNo / fSalesOrderSeqNo / fAccumBackArrvNum / fPriceFrmFlag / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate / fBomID / fVersion / fDesignVersion / fIsPDF / fIsDWG / fIsSTEP / fPurTypeCode(IsIgnore) / fNotPricingFiled(IsIgnore) / fPuTypItemID / fIsQcApproved / fWoQcNo / fIsGenPren / fQCAprvDate / fQcKindCode(IsIgnore) / fIsUpdAmt(IsIgnore) / fIsUpdQty(IsIgnore)

### T_InvD_DocMst_PU（PUM005主表，PUM006共表）关键字段

fDocMstID(PK) / fDocNo / fPlantID / fPlantCode(IsIgnore) / fPlantName(IsIgnore) / fBukrs / fBukName(IsIgnore) / fVdrID / fVdrCode(IsIgnore) / fVdrName(IsIgnore) / fTermsCode / fTermsName(IsIgnore) / fBuyerID / fBuyerCode(IsIgnore) / fBuyerName(IsIgnore) / fDepartID / fDepartCode(IsIgnore) / fDepartName(IsIgnore) / fPostingDate / fCurrCode / fCurrRate / fLocID / fLocCode(IsIgnore) / fLocName(IsIgnore) / fIsLocation(IsIgnore) / fCntSourceType / fCntSourceTypeDesc(IsIgnore) / fRemark / fTrType / fTrTypeDesc(IsIgnore) / fCreatorID / fCreator / fCDate / fStatusCode / fStatus / fModifierID / fModifier / fModiDate / fApproverID / fApprover / fAppDate / fPostCode / fPost / fPostID / fPostNa / fPostDate / fSndCurrRate / fIsAP / fIsAuClose / fIsUpdQty / fPostingID / fSourceSys / fFunCode / fAPCode / fSubTrType / fPostingYear / fPostingPeriod / fReason / fCommitCode / fCommit / fCommitID / fCommitNa / fCommitDate / fPickingRules / fPoBillCode / fPArvBillCode / fTargetNo / fReceivePostID(IsIgnore) / fReceivePostNa(IsIgnore) / fIsAutoPost(IsIgnore，PUM006场景使用)

### T_PUD_Purchase_Return（PUM014主表）关键字段

fPoReBillID(PK) / fPoReBillCode / fPoReDate / fBukrs / fBukName(IsIgnore) / fVdrID / fVdrCode(IsIgnore) / fVdrName(IsIgnore) / fPlantID / fPlantCode(IsIgnore) / fPlantName(IsIgnore) / fPrDepartID / fPrDepartCode(IsIgnore) / fPrDepartName(IsIgnore) / fQEDepartID / fQEDepartCode(IsIgnore) / fQEDepartName(IsIgnore) / fPurDepartID / fPurDepartCode(IsIgnore) / fPurDepartName(IsIgnore) / fBuyerID / fBuyerCode(IsIgnore) / fBuyer(IsIgnore) / fSQEID / fSQECode(IsIgnore) / fSQE(IsIgnore) / fTotalastNum / fPuTypeID / fPuTypCode(IsIgnore) / fPuTypName(IsIgnore) / fSourceNo / fSourceOrderSeqNo / fRemark / fStatusCode / fStatus / fCloseCode / fClose / fCommitCode / fCommit / fCommitID / fCommitNa / fCommitDate / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate / fApproverID / fApprover / fAppDate / fCloseID / fCloseNa / fCloseDate / fToAccountID / fToAccountName(IsIgnore) / fIsTransfer / fTranStatus / fTargetNo / fIsArchived / fArchivedNote / fIsStamped / fPoSrcType / fCurrCode / fSndCurrRate / fCurrRate / fAuxItemID / fAuxTypeID(IsIgnore) / fAuxItemCode(IsIgnore) / fAuxItemName(IsIgnore) / fIsNeedDel(IsIgnore) / fPArvBillID
