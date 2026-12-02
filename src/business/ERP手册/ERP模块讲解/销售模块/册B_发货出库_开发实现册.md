# 发货出库 · 开发实现册

SDM010_SalesDelivery ｜ SDM005_SalesOut

![销售模块功能菜单](../../ERP模块菜单图片/销售模块.png)

![销售模块业务流程图](../../流程图/销售模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《发货出库 · 业务与设计册》与《全局精髓与模块关联册》（销售链收尾后产出）。

## 1 数据实体与表结构

### 1.1 发货单主表 SDM010_SalesDelivery（表：`T_SDD_Sales_Delivery`，实体路径 `ZURU_ERP.Base.BusinessModel\Sales\SalesDelivery\SDM010_SalesDelivery.cs`）

主表字段规模中等（约50个落库字段，箱数/体积/重量类字段为计算落库，非IsIgnore）。关键字段：

| 字段 | 说明 | 落库/IsIgnore |
|------|------|----------------|
| fSalesDeliveryID | 主键 | 落库 |
| fSalesDeliveryNo | 发货单号 | 落库 |
| fBukrs/fCustID/fTermsCode/fCurrCode | 分单四键 | 落库 |
| fTranStatus/fTran/fTargetNo | 抛转状态/文字/目标单号 | 落库 |
| fSoSrcType/fSourceNo | 来源类型/来源编号 | 落库 |
| fCustName/fCurrName等文字字段 | 各类名称 | IsIgnore（查询时联表回填） |

### 1.2 发货单明细 SDM010_SalesDeliveryItem

字段规模较大（约150个属性，含大量物流规格字段：`fInnerPerQty/fInnerLength/fInnerWidth/fInnerHeight/fOuterPerQty/fOuterLength/fOuterWidth/fOuterHeight/fBoxQty/fVolume/fNetWeigth/fGrossWeigth`）。核心业务字段：

| 字段 | 说明 |
|------|------|
| fSalesOrderRecordID/fSalesOrderID/fSalesOrderNo/fSalesOrderSeqNo | 回指销售订单行 |
| fQty/fBaseQty | 本次发货数量（录入单位/基本单位） |
| fUnChargeOutQty/fOutQty/fSendRetQty/fUnOutQty | 出库单交互字段：选单出库数/过账出库数/退货数(做单)/未出库数 |
| fInvoiceQty | 发票数量（保留字段，本单不更新） |

### 1.3 出库单主表 SDM005_SalesOut（表：`T_InvD_DocMst_SD`，实体路径 `ZURU_ERP.Base.BusinessModel\Sales\SalesOut\Model\SDM005_SalesOut.cs`）

主表约50个落库字段，摘录见下。IsIgnore字段全部是各编号对应的中文名称回填字段（`fCustName/fTermsName/fCurrName/fPlantName/fLocName/fCntSourceTypeName/fTrTypeName`等），落库字段以业务编号为准。

| 字段 | 说明 | 落库/IsIgnore |
|------|------|----------------|
| fDocMstID | 主键 | 落库 |
| fTrType | 事务类型（ISS-SO/RCT-SO） | 落库 |
| fCntSourceType | 来源类型（SO/SONO） | 落库 |
| fPickingRules | 拣货规则 | 落库 |
| fIsAR | 是否已生成应收 | 落库 |
| fPostCode/fStatusCode | 过账/审核状态代码 | 落库 |
| fARCode | 应收客户编号 | 落库 |

### 1.4 出库单明细 T_InvD_DocItem_SD（表：`T_InvD_DocItem_SD`）

字段规模很大（120+属性），涵盖三套单位数量体系（录入/基本单位）、三币金额体系（原币/本币/第二本币）、库存主键三件套、成本快照字段。核心字段见附录，正文只摘录讲解用到的：

| 字段 | 说明 |
|------|------|
| fPlanQtq/fPlanBaseQtq | 预计出库数（录入/基本单位），Add阶段计算 |
| fTrQtq/fTrScrQtq | 实际出库数（基本/录入单位），Post阶段赋值 |
| fSalesOrderNoInv/fSalesSeqNoInv/fRefCode | 库存主键三件套 |
| fOthOrdID/fOthOrdItemID | SONO来源时回指发货单/发货单行 |
| fProdPrice/fInvAmt | 物料单价/库存金额，暂估应收成本快照的来源 |
| fCostPrice/fCostAmt | 应收单细表生成时的成本快照落点（非本表字段，是Adapt目标ARM008明细上的字段） |

## 2 生命周期与源码深读

### 2.1 发货单 Add/Update（`SDM010_SalesDeliveryBusiness.cs` L45-149）

```
方法名(entity)                                                      【伪代码提炼，逐字源码见L45-149】
  ValidQty(entity) → 校验每行发货数量 ≤ 订单可发货数量，超出则拦截
    "当前"+物料+"的发货数量超过订单未发货数量"+剩余量
  若通过 → _businessBase.Add(entity)（框架层落库）
  → _calQty.CalcDeliveryQty(entity)（回写关联数量，见2.2）
  返回结果
```

`ValidQty`（L97-149）逐行取出对应销售订单明细，先校验该订单类型`fShipType`必须等于1（"该销售订单类型对应的出货类型必须是转销售发货单"），再累加同一订单行在本单据内所有明细行的发货数量之和，与`fSalesOrderItem.fQty - fSalesOrderItem.fSendQty - fSalesOrderItem.fSendRetQty + fSalesOrderItem.fReplenishmentQty`比较——这正是业务册2.4提到的可发货公式，Add阶段的校验和转单阶段用的是同一个公式，不是各算各的。

### 2.2 发货单 Audit（L184-231）与死代码的抛转采购验收单（L233-368）

```
方法名Audit(entity)                                                  【伪代码提炼，逐字源码见L184-231】
  查主表 → 不存在则拦截"该单据不存在！"
  fStatusCode==20 → 拦截"该单据已经审核！"
  _businessBase.Audit(entity)
  若（未抛转 && fTargetNo为空 && fIsTransfer=true && fToAccountID有值）
    →（此分支整段代码L212-227已被注释，实际什么都不执行）
  返回结果
```

被注释掉的`CreatePuArriveOrder`方法（L238-368，约130行）完整保留了"发货单Adapt成采购验收单PUM008_ArriveOrder，回填工厂/部门/供应商/来源类型='30'"的全套逻辑，说明这条链路曾经被设计出来过，但当前版本连调用入口的`if`分支体都是空的注释块——不是"调用被注释、方法在跑"，是连触发条件判断之后要执行的代码本身都被整体注释，属于比第九章"死代码"案例更彻底的一种：调用点和被调方法体同时失效。

### 2.3 发货单 UnAudit（L375-403）

```
方法名UnAudit(entity)                                                 【伪代码提炼，逐字源码见L375-403】
  HasSalesOut(发货单ID) → true则拦截"有出库单记录不允许反审核!"
  _businessBase.UnAudit(entity)
  返回结果
```

`HasSalesOut`（L410-416）的判定条件是精确的三段式JOIN：`T_InvD_DocItem_SD.fOthOrdID==发货单ID` 且 关联的`SDM005_SalesOut.fTrType=="ISS-SO"` 且 `fCntSourceType=="SONO"`——只统计"从本发货单转单生成"的出库单，不会被别的来源类型（如`SO`直转）的出库记录误伤。另有一段`IsTransf`方法（L418-423）判断是否已抛转，但**没有在UnAudit里被调用**——对应2.2里说的那段被注释的抛转逻辑，因为抛转从未真正执行，这个判断方法目前是孤立的死代码。

### 2.4 发货单 Close（L533-570）

```
方法名Close(entity)                                                   【伪代码提炼，逐字源码见L533-570】
  fSalesDeliveryID为空 → 拦截"结案失败，销售发货单ID不能为空！"
  查询明细：fQty ≠ fUnChargeOutQty（或fUnChargeOutQty为空）且fQty>0 的行 → 存在则拦截
    "物料["+物料编号+"]还未全部出库，请全部出库后再进行结案操作"
  通过 → _businessBase.Close(entity)
```

这条校验没有被写进原事实库，是发货单唯一一处真正的业务闸门（相比之下Post/UnPost/Enable/UnEnable都是纯直通空壳）。

### 2.5 发货单 TransferOrder（订单转发货单，L672-918）

```
方法名TransferOrder(dto)                                              【伪代码提炼，逐字源码见L672-918】
  校验：dto.Trans_SalesOrder/Trans_SalesOrder_Item非空
  校验：所有勾选的销售订单 fStatusCode==20（已审核）且 fCloseCode!=40（未结案）
  按{fBukrs,fCustID,fTermsCode,fCurrCode}分组 GroupBy    ← 分单四键，L718
  对每组：
    生成一张发货单草稿（fSalesDeliveryNo="SIP"+时间戳）
    对组内每张订单每一行：
      fCanSendQty = fQty - fSendQty - fSendRetQty + fReplenishmentQty  ← 可发货公式，L774
      fCanSendQty<=0 → 拦截"...可发货数量<=0，不能发起转单"
      Adapt销售订单明细→发货单明细，重算箱数/体积/净重/毛重（按物料设计资料）
  逐组调用salesDeliveryBiz.Add(entity)落库
  返回结果
```

箱数计算（L846-848）：`fBoxQty=CalBoxQty(可发货数量, 外箱容量, 内箱容量)`，体积`fVolume=CalVolumes(单箱体积, 箱数)`——这两个字段只在物料设计资料（`fOuterPerQty`/`fInnerPerQty`）都不为空且不为0时才计算，否则直接置0，不会抛异常。

### 2.6 出库单 Add/Update（L72-194）与信用联动

```
方法名Add(entity)                                                     【伪代码提炼，逐字源码见L71-89，[CusAction(CheckAddAop)]】
  CheckAddAop.Before（前置校验，见2.7）
  _businessBase.Add(entity)
  SetSentQty(entity) → 按来源类型SO/SONO分两套公式更新销售订单/发货单的"选单发货数量"
  SetCustCredit(entity) → 汇总本单折后金额fFinalAmt，调用CustCreditCalculator().UseCredit占用客户信用额度
  返回结果
```

`SetCustCredit`（L150-168）传入的`fSrcType=CreditSrcType.SaleOut`——这意味着信用额度的占用点不止销售订单一处，出库单本身也会独立占用一次信用额度（`fIsNoOrder=true`标记"不挂订单也要占用"）。这是《销售订单》册的信用算法在出库单侧的延伸实现，二开信用相关逻辑时必须同时检查两处占用点，不能只改订单侧。

### 2.7 出库单 CheckAddAop.Before（`Actions\CheckAddAop.cs` L391-1073，约680行，仅摘核心判断）

```
方法名Before(context)                                                 【伪代码提炼，逐字源码见L391-1073】
  设默认值（fFunCode="SD05"、fTrType="ISS-SO"、fIsAR=false等）
  单号唯一性校验（同fTrType下fDocNo不可重复）
  工厂必填 → 反查fBukrs
  会计期间校验 PeriodDateCheckAsync(fFinTypeCode="MM")
  记账日期必填
  客户校验：存在→已审核(fStatusCode==20)→未冻结(fFinStatusCode!=1)→已启用(fEnable)
  客户+公司关联校验（T_Pub_Cust_Company）
  收款方式存在性校验、币别存在性校验
  fCntSourceType 必须是 "SO" 或 "SONO"
  同单据内 物料+UID+序列号 不可重复
  仓库校验 ValidWarehouse(EventEnum.Add)
  逐行：
    按fCntSourceType分支要求 销售订单/发货单 关联字段必填
    仓库编码存在性
    物料工厂库存资料存在且已启用
    价值更新物料 → 财务资料存在且已启用
    仓位必填（若启用仓位管理）
    批次号必填+存在性（若fIsBatch）
    序列号必填+存在性+数量必须为1（若fIsNeedSN）
    保质期到期日不能早于记账日期（若fIsChkValid）
    预计出库数必须>0
    按fPlanMode计算库存主键三件套 ← L849-878，与业务册2.5同一套规则
  库存数量校验（12字段分组键StockCheck）
  计算价值更新标识、数量更新标识
  CalcAmt（汇率/单价/金额计算，见2.8）
  验证总数：按SO/SONO两种来源分别校验"本次+历史发货量不超过未发货数量"
```

这是本单据校验最密集的一段，逐行校验加上汇总校验共两层，是Add阶段最容易出错、也是二开时最需要小心不要绕过的地方。

### 2.8 出库单 CalcAmt（L168-384）

```
方法名CalcAmt(salesOut, ...)                                          【伪代码提炼，逐字源码见L168-384】
  取本位币/第二本位币精度
  取汇率（页面币别→本位币，若相同直接=1，否则查汇率表，查不到抛异常"请设置汇率转换关系"）
  取物料单价：
    若fTrack=="S"（标准价）→ 取fPlanPrice
    若fTrack=="V"（移动平均价)且批次/序列号/库存主键均为空 → 取fVPrice
    否则 → 调用GetStockCostPriceList按库存主键查最新成本
  库存金额 fInvAmt = 预计出库数(基本单位) × 物料价格 / 价格单位
  销售金额：fTrAmt(含税)/fNetTrAmt(不含税)/fTaxTrAmt(税额)/fDisTrAmt(折扣)/fFinalTrAmt(折后)，公式详见业务册2.9
  三币金额换算 + 按各自精度AwayFromZero舍入
```

### 2.9 出库单 Audit（L259-294）

```
方法名Audit(entity)                                                   【伪代码提炼，逐字源码见L259-294】
  明细不能为空
  SalesOutValidator校验（FluentValidation规则，见附录）
  仓位必填校验 CheckLocationIDAsync（启用仓位管理的仓库，明细行仓位不能为空）
  会计期间校验
  _businessBase.Audit(entity)
  AutoPost(entity) → 若系统参数InvDocAutoPostAfterApprove包含当前公司 → 立即调用Post
```

### 2.10 出库单 Post（L591-1066，全模块最长的方法，按阶段拆解）

```
方法名Post(entity)                                                    【伪代码提炼，逐字源码见L591-1066】
  ① 单据存在性+过账状态校验（fPostCode==30拦截"SD_HasPosted"）
  ② 记账日期期间校验 PostingDateCheckAsync
  ③ 仓库校验 ValidWarehouse(EventEnum.Post)（出库方向额外校验fIsNotOut禁止出仓的仓库）
  ④ 逐行按fPlanMode计算库存主键三件套（与Add阶段同一套规则，见2.7）
     序列号校验清单收集（数量取相反数，因为是出库扣减）
  ⑤ 按12字段分组键汇总生成库存校验清单，调用StockCheck，任一不通过则拦截，
     错误消息精确到"工厂:仓库:仓位:物料:UID:批次号:序列号:销售订单号:项目号:库存数量为X,数量不足"
  ⑥ 序列号校验 SerialNoCheck（重复/数量超1/不存在三种错误码）
  ⑦ _businessBase.Post(entity) —— 框架层真正的过账落库
  ⑧ 保存fTrQtq/fTrScrQtq实际数 → 调用StockCommon.UpdateStock(fPostFlag=1)生成库存事务
  ⑨ SetOutQty(entity, OperateEnum.Post) —— 回写销售订单明细fOutQty/fBaseQty
  ⑩ LockInvAsync —— 若涉及MRP锁库订单行，释放对应锁库额度（见2.11）
  ⑪ 构造ARM008_ARBill：fStatusCode直接写20、fApproverID直接写当前用户，
     fARBillType按fTrType分ISS-SO→"AR"/RCT-SO→"AR-RET"，fAROrderNo="SOT"+时间戳
     逐行Adapt明细，fCostPrice=fProdPrice、fCostAmt=fInvAmt（成本快照）
     调用SaveARBill保存 → 回写salesOut.fIsAR=true
  ⑫ TransferAop.CreatePurReceiveAsync —— 若关联销售订单有fTargetNo（跨公司抛转），
     自动生成对方公司采购入库单（见2.12）
  返回结果
```

事实库原记录"Post六步"，从源码看实际是12个可独立失败的子阶段，"六步"更接近对①-⑦这类校验+落库主干的概括性说法，⑧-⑫这五个联动步骤（库存事务、订单回写、锁库释放、暂估应收、跨公司抛转）容易被压缩进"过账"这一个笼统描述里，但每一步都有独立的失败分支和业务含义，二开或排查问题时必须按这12步逐一定位，不能笼统地说"过账失败了"。

### 2.11 LockInvAsync / UnLockInvAsync（L1228-1336）

```
方法名LockInvAsync(entity, 出库明细, 订单明细, db)                     【伪代码提炼，逐字源码见L1228-1282】
  若关联订单行没有一条fIsHaveMrp==true → 直接返回（不涉及锁库，跳过）
  查询T_PPD_MRPRST_LockInv（fSrcType=="1"）关联本次出库的订单行
  逐条：fUnLockInvQty = 原值(或0) + 本次出库汇总的fTrQtq   ← 数值增大，即"解锁额度增加"
  批量更新fUnLockInvQty
```

```
方法名UnLockInvAsync(entity, 出库明细, db)                             【伪代码提炼，逐字源码见L1291-1336】
  查询同上，但不提前判断fIsHaveMrp（放在内层判断，等价效果）
  逐条：fUnLockInvQty = 原值(或0) - 本次出库汇总的fTrQtq   ← 数值减小，即"收回已释放的解锁额度"
  批量更新fUnLockInvQty
```

两个方法的判断条件、SQL联表结构几乎完全一致，唯一区别是加减号相反——这是一处可以合并成一个带符号参数的通用方法的重复代码，目前是复制粘贴出来的两份。

### 2.12 TransferAop.CreatePurReceiveAsync / RemovePurReceiveAsync（`Actions\TransferAop.cs`）

```
方法名CreatePurReceiveAsync(salesOut, 出库明细, 订单主表, 订单明细, db, currentTime)  【伪代码提炼，逐字源码见L36-317】
  JOIN 出库明细 与 销售订单，筛出订单.fTargetNo非空的行 → 无则直接返回（不需要抛转）
  取系统参数 IsAutoApprovedTrDoc
  按fTargetNo（对方采购订单号）分组，每组生成一张PUM005_PurReceiveDTO：
    主表：Adapt自采购订单，重设默认值（fTrType="RCT-PO"、fCntSourceType="PO"、fIsAP=true、fIsAuClose=true）
      查T_Sys_Transfer_Setting取默认仓库/仓位，取不到则拦截"抛转采购入库，未设置默认仓库(位)数据"
    明细：Adapt自出库明细，回填采购订单行号/单位换算后的数量
  调用PUM005业务层Add() → 若IsAutoApprovedTrDoc=="1" → 连续调用Audit()、（视对方公司是否自动过账参数而定）Post()
```

```
方法名RemovePurReceiveAsync(salesOut, db)                              【伪代码提炼，逐字源码见L378-462】
  查T_InvD_DocMst_PU中fTargetNo==本出库单号 的采购入库单列表 → 无则返回
  若IsAutoApprovedTrDoc=="0"：存在已审核(fStatusCode==20)的 → 拦截，要求先人工处理
  若IsAutoApprovedTrDoc=="1"：
    已过账(fPostCode==30)才允许继续 → 先UnPost，再（视参数）UnAudit
  最终对每张关联采购入库单调用Delete()物理删除
```

**跨模块影响点提前预告**：这条链路的触发前提（销售订单`fTargetNo`何时被写入、对应采购侧`CreatePuOrderAsync`是否活跃）属于《销售订单》与《采购订单》两册各自的既定结论范畴，本册在L47-49读到的JOIN条件只确认了"出库单Post时会检查订单的fTargetNo"这一个事实，不重新判定"销售抛采购"和"采购抛销售"两条链路谁启用谁停用——若两册结论出现矛盾，以更晚重新核实源码的结论为准。

## 3 转单机制

### 3.1 销售订单 → 发货单（SO→SDM010，见2.5 TransferOrder）

无独立TransOrder过滤器文件，转单逻辑内嵌在`SDM010_SalesDeliveryBusiness.TransferOrder`方法里，核心过滤条件：`fStatusCode==20 AND fCloseCode!=40 AND (fQty-fSendQty-fSendRetQty+fReplenishmentQty)>0`。

### 3.2 销售订单/发货单 → 出库单（SO/SONO→SDM005，见2.7 Picking）

同样没有独立TransOrder文件，转单前的"可选数量"计算靠`GetUnSendQtyList`（L1499-1536）：来源`SONO`时按`发货单.fQty - fUnChargeOutQty + fRetQty`；来源`SO`时按`订单.fQty - fSendQty - fSendRetQty + fReplenishmentQty`——与业务册2.4的可发货公式一致，只是`SONO`路径换成了以发货单自己的字段为基准，而不是原始订单字段。

### 3.3 出库单 → 采购入库单（跨公司抛转，见2.12）

字段映射摘要：

| 出库单/订单字段 | 采购入库单字段 | 映射说明 |
|-----------------|---------------|----------|
| 订单.fTargetNo | 查得对方采购订单fPoBillCode | 定位要抛转到哪张采购订单 |
| 出库单.fPostingDate | 采购入库单.fPostingDate | 记账日期同步 |
| 出库单明细.fTrQtq | 采购入库单明细.fTrQtq | 数量直接同步（同基本单位口径） |
| 出库单明细.fTrScrQtq（单位相同时） | 采购入库单明细.fTrScrQtq | 单位不同则按采购订单行fUnitQty/fBaseUnitQty折算 |

## 4 审核联动全景

| 联动项 | 触发条件 | 启停状态 |
|--------|----------|----------|
| 发货单抛转采购验收单 | 审核 | **停用**（判断条件的if分支体已整段注释，L212-227） |
| 出库单审核后自动过账 | 系统参数InvDocAutoPostAfterApprove包含当前公司 | 启用（AutoPost，L296-322） |
| 出库单反过账后自动反审核 | 同上参数 | 启用（AutoUnAudit，L323-332） |
| 出库单Post生成暂估应收 | 过账成功 | 启用（无参数开关，无条件执行） |
| 出库单Post跨公司抛转采购入库 | 关联订单fTargetNo非空 | 启用，是否自动审核过账受IsAutoApprovedTrDoc控制 |
| 出库单反过账清理跨公司采购入库 | 关联出库单号被对方采购入库单fTargetNo引用 | 启用，处理方式受IsAutoApprovedTrDoc控制 |

## 5 Controller与DoAction端点表

| 单据 | 端点/Action | 业务含义 |
|------|-------------|----------|
| SDM010 | 标准CRUD（Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Close/UnClose/Post/UnPost/Import/Export） | 发货单标准生命周期，Post/UnPost为空壳 |
| SDM010 | DoAction("Item\|\|TransferOrder") | 销售订单转发货单（分单四键） |
| SDM010 | DoAction("CalculateShipment") | 页面实时计算箱数/体积/毛重，不落库，仅供前端展示 |
| SDM005 | 标准CRUD | 出库单标准生命周期 |
| SDM005 | DoAction("Picking") | 拣货：按FIFO/LIFO/NOSUG规则从可用库存分配出库明细行 |
| SDM005 | DoAction("GetInvQty") | 查询指定库存主键组合的当前可用库存 |
| SDM005 | DoAction("GetDataSourceByBatch"/"GetDataSourceBySerial") | 批次/序列号下拉数据源，按物料FP/SFP/RM类型和库存主键动态拼接SQL过滤条件 |
| SDM005 | DoAction("SDM005CalAmount") | 金额重算（未在本册展开，属于前端联动计算） |

## 6 二开指南

**扩展点**：
- 发货单转采购验收单（`CreatePuArriveOrder`）若要复活，需要同时取消Audit方法里的注释判断和方法体本身的注释，且要重新核对字段映射是否还适配当前PUM008实体结构（该代码可能已因PUM008字段变更而过时）。
- `LockInvAsync`/`UnLockInvAsync`重复代码建议合并为单一带符号参数的方法，降低后续维护时两处不同步的风险。

**开发约束（铁律）**：
1. 库存主键三件套（`fSalesOrderNoInv/fSalesSeqNoInv/fRefCode`）的计算规则必须在Add和Post两处保持完全一致，任何一处单独改动都会导致库存扣减对不上库存查询。
2. 暂估应收生成逻辑（`fStatusCode`直接写20）不能改成走标准Audit流程，否则会绕过Post阶段其他步骤已经做过的一致性保证，产生双重审核副作用。
3. 12字段库存校验分组键的字段顺序和取值来源，必须与`StockCommon.GetInvQtyList`查询可用库存时用的键完全对应，否则会出现"查得到库存但扣不出来"或反之的错配。

## 7 技术风险

- **NOLOCK脏读**：全部查询清一色`With(SqlWith.NoLock)`，在高并发出库场景下，库存数量校验读到的可能是尚未提交的中间态，理论上存在超卖窗口，依赖后续的`StockCheck`在真正扣减时兜底而不是在校验阶段就100%保证。
- **精度**：三币金额分别按`firstfPrecision`/`sndfPrecision`/`currPrecision`各自精度舍入，`MidpointRounding.AwayFromZero`模式统一，若三个精度配置来源（本位币表/第二本位币表/交易币别表）任一维护错误，三套金额会互相不平。
- **宽表**：`T_InvD_DocItem_SD`单表120+字段，混合了三套单位数量体系和三币金额体系，查询/导出时选错字段极易张冠李戴（如把`fAmt`当成`fTrAmt`）。
- **事务一致性**：Post方法12个子阶段之间没有统一的显式数据库事务包裹的痕迹（各阶段各自调用`ExecuteCommandAsync`），若中间某一步失败（如暂估应收保存失败），前面已经落库的库存事务、订单回写可能已经生效，需要确认框架层`_businessBase.Post`是否统一包了事务；若没有，存在"库存已扣、应收没生成"的中间态风险。

## 8 跨模块影响点

- **对采购模块**：跨公司抛转销售订单的出库过账会直接在对方公司自动创建（甚至自动审核过账）一张采购入库单——采购侧看到"莫名多出来的入库单"，源头就是本单据的Post动作，不是采购员手工录入的。
- **对计划模块（MRP）**：出库过账的锁库释放（`LockInvAsync`）直接改写MRP运算依赖的`T_PPD_MRPRST_LockInv`表，MRP下一次运算时读到的可用库存额度会反映这次出库的影响。
- **对财务模块（应收/总账）**：Post阶段自动生成并自动审核的暂估应收单，是应收账龄分析、坏账计提的起点数据来源，出库单一旦被错误反过账清理，对应应收单也需要联动处理，否则应收账会留下孤儿记录。
- **对销售订单模块**：`SetOutQty`/`SetSentQty`两个方法分别在Post和Add/Update/Delete时回写订单/发货单明细的累计数量字段，这是"回写机制"范式在销售出库场景的具体落地——任何绕过标准Add/Post直接改库的数据修复操作，都会导致订单明细的累计字段与实际出库记录脱节。

对应《全局精髓与模块关联册》条目：物理表按业务语义复用、回写机制、暂估机制、判断启用停用需穷举调用点（销售链收尾后填入具体编号）。

## 附录 实体速查表

### SDM010_SalesDelivery（主表，节选高频字段）

| 字段 | 中文注释 |
|------|----------|
| fSalesDeliveryID | 主键 |
| fSalesDeliveryNo | 发货单号 |
| fBukrs | 集团/公司代码 |
| fCustID | 客户ID |
| fTermsCode | 收款方式编号 |
| fCurrCode | 币别编号 |
| fSoSrcType | 来源类型 |
| fSourceNo | 来源编号 |
| fTranStatus/fTran/fTargetNo | 抛转状态/文字/目标单号 |
| fARCode | 应收客户编号 |
| fTotalastNum/fTotalVolume/fTotalWeight | 汇总数量/体积/毛重 |

### SDM010_SalesDeliveryItem（明细，节选高频字段）

| 字段 | 中文注释 |
|------|----------|
| fSalesDeliveryItemID | 主键 |
| fSalesOrderRecordID/fSalesOrderID/fSalesOrderNo/fSalesOrderSeqNo | 回指销售订单 |
| fQty/fBaseQty | 发货数量（录入/基本单位） |
| fUnChargeOutQty/fOutQty | 选单出库数量/出库数量(过账) |
| fSendRetQty/fRetQty | 退货数量(做单)/退货数量(过账,不显示) |
| fInnerPerQty/fInnerLength/fInnerWidth/fInnerHeight/fInnerLUnitCode | 内箱规格 |
| fOuterPerQty/fOuterLength/fOuterWidth/fOuterHeight/fOuterLUnitCode | 外箱规格 |
| fBoxQty/fVolume/fNetWeigth/fGrossWeigth | 箱数/体积/净重/毛重 |
| fInvoiceQty | 发票数量（保留，不更新） |

### SDM005_SalesOut（主表，节选高频字段）

| 字段 | 中文注释 |
|------|----------|
| fDocMstID | 出入库单ID |
| fDocNo | 出入库单号 |
| fTrType | 事务类型 |
| fSubTrType | 子事务类型 |
| fCustID/fCustCode | 客户ID/编号 |
| fTermsCode | 收款方式编号 |
| fPostingDate | 记账日期 |
| fPickingRules | 拣货规则 |
| fCntSourceType | 来源类型 |
| fSalesOrderNo/fSalesDeliveryNo | 关联销售订单号/发货号 |
| fIsAuClose | 是否自动结案 |
| fARCode | 应收客户编号 |
| fIsAR | 是否生成发票（应收） |
| fPostingYear/fPostingPeriod | 会计年度/期间 |
| fBukrs | 公司代码 |
| fPostingID | 会计凭证ID |

### T_InvD_DocItem_SD（明细，节选高频字段，共约120个属性，此处只列正文引用过的）

| 字段 | 中文注释 |
|------|----------|
| fDocItemID/fDocMstID | 主键/回指主表 |
| fSalesSeqID/fSalesOrderID/fSalesOrderNo/fSalesSeqNo | 回指销售订单 |
| fOthOrdID/fOthOrdItemID | SONO来源时回指发货单/发货单行 |
| fPlantID/fLocID/fLocationID | 工厂/仓库/仓位 |
| fProdID/fProdRefID/fBatchNo/fSerialNo | 物料/物料定制/批次/序列号 |
| fPlanQtq/fPlanBaseQtq | 预计出库数（录入/基本单位） |
| fTrQtq/fTrScrQtq | 实际出库数（基本/录入单位） |
| fSalesOrderNoInv/fSalesSeqNoInv/fRefCode | 库存主键三件套 |
| fInvType | 库存类型（固定"G"） |
| fProdPrice/fInvAmt | 物料单价/库存金额 |
| fTrAmt/fNetTrAmt/fTaxTrAmt/fDisTrAmt/fFinalTrAmt | 含税/不含税/税额/折扣/折后金额（原币） |
| fPurOrdID/fPurOrdItemID/fVdrID | 委外/关联采购信息预留字段 |
