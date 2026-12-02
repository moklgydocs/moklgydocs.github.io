# 销售退货 · 开发实现册

SDM006_SalesRet

![销售模块功能菜单](../../ERP模块菜单图片/销售模块.png)

![销售模块业务流程图](../../流程图/销售模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《销售退货 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 主表 SDM006_SalesRet（物理表 `T_InvD_DocMst_SD`，与SDM005共表）

`ZURU_ERP.Base.BusinessModel\Sales\SalesRet\SDM006_SalesRet.cs`，类头`[SugarTable("T_InvD_DocMst_SD", "ZURU_ERP")]`。落库字段（非`IsIgnore`）：

| 字段 | 类型 | 含义 |
|------|------|------|
| fDocMstID | int (PK, Identity) | 出入库单ID |
| fPlantID | int | 工厂ID（`fPlantCode`/`fPlantName`为IsIgnore展示字段） |
| fBukrs | int | 公司代码 |
| fDocNo | string | 销售退货单号 |
| fPostingDate | DateTime | 记账日期 |
| fTrType | string | 事务类型，本单据固定"RCT-SO" |
| fSubTrType | string | 子事务类型 |
| fCustID | int | 客户ID（`fCustCode`/`fCustName`为IsIgnore） |
| fTermsCode | string | 收款方式编号 |
| fDepartID | int | 部门ID |
| fSalerID | int | 业务员ID |
| fCurrCode | string | 币别编号 |
| fLocID | int | 仓库ID |
| fCntSourceType | string | 来源类型：SO（直转订单）/ SODO（转出库单） |
| fIsAutoBatch | bool | 是否自动生成批次 |
| fIsAR | bool | 是否已生成应收单 |
| fARCode | string | 应收客户编号 |
| fStatusCode / fStatus | int / string | 状态代码/状态文本，0录入 20已审核 |
| fPostCode / fPost | int / string | 过账状态代码/文本，0未过账 30已过账 |
| fCommitCode / fCommit | int / string | 提交状态 |
| fCurrRate / fSndCurrRate | decimal | 汇率（本币/第二本币） |
| fTargetNo | string | 抛转单号，公司间交易场景使用 |
| fCreatorID/fCreator/fCDate、fModifierID/fModifier/fModiDate、fApproverID/fApprover/fAppDate、fPostID/fPostNa/fPostDate | — | 标准操作留痕字段组 |
| fIsAuClose | bool | 是否自动结案 |
| fPostingYear / fPostingPeriod | string | 会计年度/期间 |
| fPostingID | int | 会计凭证ID |

**IsIgnore计算字段**：`fPlantCode/fPlantName`、`fBukName`、`fTrTypeName`、`fCustCode/fCustName`、`fTermsName`、`fDepartCode/fDepartName`、`fSalerCode/fSalerName`、`fCurrName`、`fLocCode/fLocName/fIsLocation`、`fCntSourceTypeName`——全部是查询时JOIN带出的展示字段，不落库。

### 1.2 明细表 SDM006_SalesRetDetail

关键字段：`fDocItemID`（PK）、`fDocMstID`、`fDocItemNo`（行号）、`fSalesOrderID`/`fSalesSeqID`（销售订单/订单行ID）、`fSalesOrderNo`/`fSalesSeqNo`（展示）、`fOthOrdID`/`fOthOrdItemID`（来源出库单/出库单行ID，仅SODO来源时有值）、`fOthOrd`/`fOthOrdItem`（展示）、`fProdID`及一组物料展示字段、`fQty`（销售订单数量）、`fOutQty`（出库数量）、`fCanRetQty`（可退货数量，前端展示上限）、`fSalUnitCode`（销售单位）、`fPlantID`/`fLocID`/`fLocationID`（工厂/仓库/仓位）。Post阶段额外写入`fTrQtq`（库存事务数量=`fPlanBaseQtq`）、`fTrScrQtq`（录入数量=`fPlanQtq`）、`fBatchNo`（自动生成批次场景）。

## 2 生命周期与源码深读

主文件`SDM006_SalesRetBusiness.cs`（1532行），无独立`AuditAop.cs`/`PostAop.cs`——**审核、过账的核心逻辑直接写在`SDM006_SalesRetBusiness`类的`Audit`/`Post`方法体里**，只有Add/Update挂了`[CusAction(nameof(AddAop))]`前置切面（`Actions/AddAop.cs`，432行）。

### 2.1 Add（L63-81）与AddAop前置校验

```
Add(entity)
  result = _businessBase.Add(entity)   // 落库
  若成功：
    UpdateSalesOrderSendRetQty(entity) → 刷新SDM004订单行 fSendQty / fSendRetQty（做单口径）
    UpdateSalesOut(entity)             → 若来源SODO，回写SDM005出库单明细 fRetQty/fRetBaseQty
    SetCustCredit(entity)              → 立即释放客户信用额度（fAmount = -折后金额合计）
```
【伪代码提炼，逐字源码见L63-81】

`AddAop.Before`（L48-431，未逐行摘录，核心校验点用真实源码摘录）：

```csharp
// L56-62：同一单据内物料+UID+序列号不可重复
if (/* 重复项存在 */)
{
    apiResult.msg = locator["SD_SalesOutDuplicate"];//同一出入库单据中，物料 + UID + 序列号不可重复
}
```
```csharp
// L396,405,420：三条独立的即时超发校验，分别对应不同的比较基准
apiResult.msg = locator.GetResByPara("SD_SalesOutValidRetQty3", [...]); //销售订单&1行&2 退货数量超过出库数量
apiResult.msg = locator.GetResByPara("SD_SalesOutValidRetQty2", [...]); //销售订单&1行&2 退货数量超过发货数量
apiResult.msg = locator.GetResByPara("SD_SalesOutValidRetQty1", [...]); //销售出库单&1行&2 退货数量超过出库数量
```

### 2.2 Delete（L113-175）：反向注销三件套

```csharp
// L117-123：已审核不能删除
var salesRet = ...FirstAsync();
if (salesRet?.fStatusCode == 20)
{
    result.msg = "已审核，则不能删除";
}
// L126-132：公司间交易的退货单额外闸门
if (!string.IsNullOrEmpty(salesRet?.fTargetNo) && entity.fIsTurnOrder == false)
{
    result.msg = "公司间交易的销售退货单不允许删除";
}
```
删除成功后**手动执行三个反向注销动作**（L142-171）：`UpdateSalesOrderSendRetQty`/`UpdateSalesOut`重新计算（此时明细已删，等于把之前占的量退回去）→直接`Deleteable`清理`Inv_TrHistItem`/`Inv_TrHistMst`里`fTrType=="RCT-SO"`且`fDocMstID`匹配的记录→`CustCreditCalculator().ReturnCredit`收回Add阶段释放掉的信用额度。

### 2.3 Audit（L182-208）与CheckOthOrdPostingDate（L215-305）

```
Audit(entity)
  期间校验(PeriodDateCheckAsync) 失败则返回
  明细为空 → 拦截"退货明细不能为空"
  CheckOthOrdPostingDate(entity) 失败则返回     // 见下方
  _businessBase.Audit(entity)
  若系统参数开启自动过账 → AutoPost(entity)
```
【伪代码提炼，逐字源码见L182-208】

`CheckOthOrdPostingDate`按来源类型分两条完全不同的SQL路径（真实SQL，L236-245节选）：

```sql
SELECT a.fSalesSeqID,
       SUM(CASE WHEN b.fTrType = 'ISS-SO' THEN a.fTrQtq ELSE 0 END) AS fTrQtq_Iss,
       SUM(CASE WHEN b.fTrType = 'RCT-SO' THEN a.fTrQtq ELSE 0 END) AS fTrQtq_Rct
FROM T_InvD_DocItem_SD a WITH(NOLOCK)
INNER JOIN T_InvD_DocMst_SD b WITH(NOLOCK) ON a.fDocMstID = b.fDocMstID
INNER JOIN STRING_SPLIT('{soItems逗号拼接}', ',') s ON a.fSalesSeqID = TRY_CAST(s.value AS INT)
WHERE b.fTrType IN('ISS-SO', 'RCT-SO')
  AND ((b.fTrType = 'ISS-SO' AND b.fPostCode = 30) OR (b.fTrType = 'RCT-SO' AND b.fStatusCode = 20))
  AND b.fPostingDate <= {本次退货记账日期} AND b.fDocMstID <> {本单ID}
GROUP BY a.fSalesSeqID
```
判断：`findItem.fTrQtq_Iss - findItem.fTrQtq_Rct - item.fTrQtq < 0` → 拦截，错误消息原文：
`"{记账日期}前销售订单{订单号} 行{行号} 退库数量超过出库数量,请修改记账日期或使用客户相关的其他入库单"`（L252、L276）

来源类型为`SODO`时改走另一条查询（L292-301）：直接找有没有更早记账日期还未处理的出库单记录，拦截消息原文：
`"当前记账日期不能小于销售出库单{单号} 的记账日期{日期} ，请检查!"`（L299）

### 2.4 Post（L475-876）：完整执行链

```
Post(entity)
  查salesRet（强制fTrType=="RCT-SO"）不存在则拦截
  已过账（fPostCode==30）则拦截"SD_HasPosted"
  期间校验（PostingDateCheckAsync）
  仓库校验（ValidWarehouse，见2.6）
  逐明细行：
    fTrQtq = fPlanBaseQtq；fTrScrQtq = fPlanQtq
    批次管理物料且未填批次号：
      若fIsAutoBatch=true → 按"单号+物料+关联UID+生产日期+到期日期"分组自动生成批次号
      否则 → 拦截"批次号不能为空"
    序列号管理物料 → 加入序列号校验清单；若fIsNeedSN且已填序列号 → 校验该序列号当前库存必须为0，否则拦截
  序列号统一校验（_stockCommon.SerialNoCheck）→ 10002/10003/10004三种失败码分别格式化错误消息
  _businessBase.Post(entity) 落库
  批量更新明细 fTrQtq/fTrScrQtq/fBatchNo
  _stockCommon.UpdateStock(stockUpdateEntity{fTrType="RCT-SO", fPostFlag=1}) → 生成库存事务
  _SDM006Common.SetRetQty(dto) → CalcRetQty → 回写SDM004订单行"过账口径"退货数量
  UpdatefReplenishmentQty(...) → 若退货类型=退货补货，累加SDM004订单行补货数量
  构造ARM008_ARBill（见2.5）
```
【伪代码提炼，逐字源码见L475-876，关键判断/SQL已在正文和2.5单独摘录】

### 2.5 暂估应收单构造（Post内，L686-734节选）

```csharp
var arBill = salesRet.Adapt<ARM008_ARBill.ARM008_ARBill>();
arBill.fAROrderNo = "RCTSO" + timestamp.ToString();   // 编号规则：模块前缀+Unix时间戳，非"模块代号+三位数字"常规
arBill.fARBillType = salesRet.fTrType == "ISS-SO" ? "AR" : (salesRet.fTrType == "RCT-SO" ? "AR-RET" : "");
arBill.fARSrcType  = salesRet.fTrType == "ISS-SO" ? "20" : (salesRet.fTrType == "RCT-SO" ? "30" : ""); //待定
arBill.fTotalTrAmt = 0 - salesRetItemList.Sum(r => r.fTrAmt);   // 金额全部取负
arBill.fRevStatus = 1;          // 核销状态：未结算
arBill.fStatusCode = 20;        // 直接置"已审核"，不走Audit()方法
arBill.fPostCode = 0;           // 过账状态：未过账
arBill.fInvoiceFlag = false;    // 是否开票：否
```
**反直觉点**：由于本方法查询salesRet时已经强制`fTrType == "RCT-SO"`（L485），上面三元表达式里"ISS-SO"对应的分支在这个方法的执行路径下永远选不中——`fARBillType`实际恒为"AR-RET"，`fARSrcType`实际恒为"30"。这两行三元表达式是从SDM005对应代码复制过来的，保留了SDM005场景（`fTrType=="ISS-SO"`时生成"AR"）的分支，但在SDM006里从未真正生效。`//待定`这个注释本身说明原作者对`fARSrcType`的编号规则也没有十足把握。

### 2.6 仓库四类校验（SDM006_Common.ValidWarehouse，L161-211节选）

```csharp
if (warehouses.Any(r => r.fLocType != 1)) → "工厂{0}仓库{1}不为实仓，请检查"
if (warehouses.Any(r => r.fIsOutMake == true)) → "工厂{0}仓库{1}为委外仓，请检查"
if (warehouses.Any(r => r.fStatusCode != 20)) → "工厂{0}仓库{1}未审核，请检查"
if (eventEnum == Post && fTrType=="RCT-SO" && warehouses.Any(r => r.fIsNotIn == true)) → "工厂{0}仓库{1}禁止入仓，请检查"
if (eventEnum == UnPost && fTrType=="RCT-SO" && warehouses.Any(r => r.fIsNotOut == true)) → "工厂{0}仓库{1}禁止出仓，请检查"
```

### 2.7 UnAudit / Enable / Submit 等——大量空壳直通

```
UnAudit(entity)
  已过账(fPostCode==30) → 拦截"SD_HasPostedCannotReview"
  期间校验
  _businessBase.UnAudit(entity)   // 无额外业务联动
Submit / UnSubmit / Enable / UnEnable
  直接 return await _businessBase.XXX(entity)   // 零自定义逻辑，纯框架样板
```
【伪代码提炼，逐字源码见L370-427】

## 3 转单机制

| 来源类型 fCntSourceType | 触发方式 | 回写目标 |
|---|---|---|
| SO | 直接从销售订单转单，跳过出库单 | 只回写SDM004订单明细的做单口径字段（fSendQty/fSendRetQty），不涉及具体出库单行 |
| SODO | 从具体一张SDM005销售出库单转单 | 除回写SDM004订单明细外，还精确回写该出库单明细行的`fRetQty`/`fRetBaseQty`（`SDM006_Common.UpdateSalesOut`，L29-74） |

`UpdateSalesOut`核心逻辑（L40-72节选）：

```csharp
// 汇总本次+历史所有RCT-SO退货明细中，指向同一张出库单同一行的退货量
var fRetQty = fSDM006_SalesRetDetails.Where(r => r.fOthOrdItemID == detail.fOthOrdItemID).Sum(r => r.fRetQty) ?? 0;
if (fRetQty > fSDM005_SalesOutDetail.fTrScrQtq)
{
    apiResult.msg = "退货数量不能大于原销售出库单出库数量";
}
fSDM005_SalesOutDetail.fRetQty = fRetQty;  // 汇总值整体覆盖写回，不是增量累加
```
**注意**：这里是把"该出库单行历史所有退货记录之和"整体重新计算后覆盖写回，不是简单地`+=`本次退货量——这样即使某次退货被删除或修改，回写结果也始终是当前真实汇总值，不会因为漏调用一次而产生累计误差（对照PUM005/PUM006的`fAccum`累计字段是"逐次增量回写"，这里是"每次全量重算"，两种回写策略并存于系统里，是二开时需要先分辨清楚再动手的细节）。

## 4 审核联动全景

| 阶段 | 联动动作 | 启停状态 |
|------|----------|----------|
| Add/Update | 刷新SDM004订单行做单口径退货数量 | 活跃 |
| Add/Update | 回写SDM005出库单明细fRetQty（仅SODO来源） | 活跃 |
| Add/Update | 释放客户信用额度 | 活跃 |
| Delete | 反向重算做单口径数量、清理库存交易历史、收回信用额度 | 活跃 |
| Audit | 期间校验+CheckOthOrdPostingDate双维度防超发 | 活跃 |
| Audit（可选） | 自动过账（AutoPost，受系统参数`InvDocAutoPostAfterApprove`控制） | 活跃，受参数开关 |
| Post | 库存事务生成、过账口径退货数量回写、暂估应收自动生成并自动审核 | 活跃 |
| Post | 退货补货类型下累加SDM004订单行补货数量（UpdatefReplenishmentQty） | 活跃 |

## 5 Controller与DoAction端点表

`SDM006_SalesRetController`继承`InitController<SDM006_SalesRetDTO>`，标准生命周期动作（Add/Update/Delete/Audit/UnAudit/Post/UnPost/Close/UnClose/Submit/UnSubmit/Enable/UnEnable/Import/Export）由基类反射路由，不在本Controller里单独声明。本Controller自身声明的端点：

| 端点 | 方法 | 业务含义 |
|------|------|----------|
| GetDataSourceByBatch | POST | 批次号下拉数据源 |
| GetDataSourceBySerial | POST | 序列号下拉数据源 |
| CalAmount | POST | 明细金额重算（币别/税率变化时前端触发） |
| GetDataSource | POST | 通用数据源查询 |
| GetDataSourceV2 | POST | 通用数据源查询V2版本 |

`DoAction`分发（L1238-1281）只处理上述查询类动作，`default`分支直接返回success而不抛异常——源码注释"不是自己的动作，不要throw，因为平台可能使用这个通用方法做额外处理"（L1269），说明这是一个刻意设计的宽容降级，不是遗漏。

## 6 二开指南

- **扩展点**：`SDM006_Common`类集中了所有跨单据回写逻辑（`UpdateSalesOut`/`UpdateSalesOrderSendRetQty`/`SetRetQty`/`SetCustCredit`/`ValidWarehouse`），新增业务分支优先考虑扩展这个类而不是散落改主Business文件。
- **开发约束（铁律）**：
  1. 任何针对`T_InvD_DocMst_SD`/`T_InvD_DocItem_SD`的新查询，必须带`fTrType`过滤条件，否则会把SDM005出库记录和SDM006退货记录混在一起。
  2. 不要把`fSendRetQty`（做单口径）和`fRetQty`（过账口径）混用——前者在Add阶段就更新，后者要等Post，用错字段会导致"看起来能发货但实际库存还没冲减"的假象。
  3. 修改`AddAop.cs`的三条超发校验（L396/405/420）时，要同步检查`CheckOthOrdPostingDate`的Audit阶段校验逻辑是否也需要同步调整——两处校验目的不同但容易被误认为"重复代码可以删一个"。

## 7 技术风险

- **`fARSrcType`死分支**：见2.5，代码留了从未生效的分支和一处坦白的"待定"注释，未来如果这张单据支持了其它`fTrType`取值（目前仓库里没有迹象但结构上没有硬性禁止），这行代码的行为需要重新评估。
- **两种回写策略并存**：`UpdateSalesOut`是"全量重算覆盖写回"，而其它单据（如采购侧）是"增量累加"，二开时必须先确认当前改的是哪一种，否则容易引入重复计算或遗漏历史数据的bug。
- **精度**：`fTrAmt`/`fNetTrAmt`/`fTaxTrAmt`等金额字段在构造暂估应收单时统一取负（`0 - Sum(...)`），未见到显式的精度/舍入处理代码，依赖上游SDM005明细行本身已经按精度处理过。

## 8 跨模块影响点

- **对SDM004销售订单**：影响`fSendQty`/`fSendRetQty`（做单口径，Add时）与实际的"补货数量"字段（Post时，退货补货场景）。
- **对SDM005销售出库单**：来源为SODO时，直接覆盖写回对应明细行的`fRetQty`/`fRetBaseQty`；共享物理表意味着任何SDM005的表结构变更都会直接影响SDM006。
- **对客户信用额度（CustCreditCalculator）**：Add即释放、Delete收回，与SDM004"审核占用"的时机不对称，二开涉及信用额度逻辑时必须同时检查这两处调用点。
- **对ARM应收模块**：Post直接构造并"自动审核"一张ARM008暂估应收单，红字冲抵正式发票——这条链路留给未来的"销售发票与收款核销"专册详细展开，本册只描述SDM006这一侧的生成逻辑。

## 附录 实体速查表

**主表 SDM006_SalesRet**（落库字段）：fDocMstID、fPlantID、fBukrs、fDocNo、fPostingDate、fTrType、fSubTrType、fCustID、fTermsCode、fDepartID、fSalerID、fCurrCode、fLocID、fCntSourceType、fIsAutoBatch、fIsAR、fRemark、fARCode、fStatusCode、fStatus、fPostCode、fPost、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate、fApproverID、fApprover、fAppDate、fPostID、fPostNa、fPostDate、fIsAuClose、fPostingYear、fPostingPeriod、fReason、fPostingID、fSourceSys、fFunCode、fCurrRate、fSndCurrRate、fCommitCode、fCommit、fCommitID、fCommitNa、fCommitDate、fTargetNo。

**主表 IsIgnore展示字段**：fPlantCode、fPlantName、fBukName、fTrTypeName、fCustCode、fCustName、fTermsName、fDepartCode、fDepartName、fSalerCode、fSalerName、fCurrName、fLocCode、fLocName、fIsLocation、fCntSourceTypeName。

**明细表 SDM006_SalesRetDetail**（节选核心字段）：fDocItemID、fDocMstID、fDocItemNo、fSalesOrderID、fSalesSeqID、fSalseItemID、fSalesOrderNo、fSalesSeqNo、fOthOrdID、fOthOrdItemID、fOthOrd、fOthOrdItem、fProdID、fProdCode、fProdName、fProdDesc、fRefUID、fRefProdCode、fQty、fOutQty、fCanRetQty、fSalUnitCode、fPlantID、fLocID、fLocCode、fLocName、fIsLocation、fLocationID（其余物料展示字段/币别金额字段结构与SDM005明细基本对齐，未逐一列出）。
