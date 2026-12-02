# 应付单与付款单 · 开发实现册

APM001_PayAble ｜ APM002_OthPayAble ｜ APM003_PayBill ｜ APM004_OthPayBill

![财务模块功能菜单（上）](../../ERP模块菜单图片/财务模块%28上%29.png)

![财务模块业务流程图](../../流程图/财务模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《应付单与付款单 · 业务与设计册》与《全局精髓与模块关联册》（财务链收尾后产出）。

## 1 数据实体与表结构

### 1.1 APM001_PayAble（正式应付单）

主表`APM001_PayAbleMst`共68个落库字段（`ZURU_ERP.Base.BusinessModel\APM\PayAble\APM001_PayAbleMst.cs`），关键字段：

| 字段 | 含义 |
|------|------|
| fAPBillType | 单据类型：AP-Bill正常/AP-Inter公司间 |
| fDealingsSrcType | 来源类型：2=红冲来源标记，6=预付款核销场景 |
| fIsReded | 是否已红冲 |
| fSourceNo | 来源单号（红冲单指回蓝字单号） |

明细表`APM001_PayAbleItem`共114个落库字段，核心累计字段组：`fPayQty/fBasePayQty/fPayTrAmt/fPayAmt/fPaySndAmt`（累计已付）、`fRevQty/fBaseRevQty/fRevTrAmt/fRevAmt/fRevSndAmt`（累计已核销）；`fAccmRevTrAmt`标注`[SugarColumn(IsIgnore = true)]`——不落库，是关联采购订单行的预付款累计核销额，查询时临时计算。

### 1.2 APM002_OthPayAble（其他应付单）

`APM002_OthPayAbleMst`/`APM002_OthPayAbleItem`，字段结构与APM001近乎对称（往来对象四分类`fDealingsType`、三币精度字段、累计付/核销字段组）。**没有找到APM002自己的TransOrder过滤器**（全仓库搜索`Business\APM`下的`*TransOrder*`/`*TransPayBill*`目录，只有APM001和APM008各有一份），这是本组最重要的新发现，详见3.3。

### 1.3 APM003_PayBill（付款单）

主表`APM003_PayBillMst`共69字段，明细`APM003_PayBillItem`共127字段。同目录下还有`APM003_PayBillGroup.cs`（付款分组汇总，映射`T_APD_PayBill_Group`）和`APM003_PayBillMro.cs`（映射`T_APD_PayBill_Mro`）——这两张表是APM003的本体声明。

### 1.4 APM004_OthPayBill（其他付款单）

`APM004_OthPayBillMst`/`APM004_OthPayBillItem`。**`APM004_OthPayBillGroup.cs`/`APM004_PayBillMro.cs`是本地重复声明**，`[SugarTable]`指向的物理表分别是`T_APD_PayBill_Group`/`T_APD_PayBill_Mro`——与APM003的`APM003_PayBillGroup`/`APM003_PayBillMro`是**同一张物理表**，是"表结构跨项目重复声明"架构惯例的又一实例（此前已在SDM004_SalesOrder、PurchaseRet.cs、T_InvD_DocItem_Inv等处见过）。`APM004_PayBillMro.cs`的类注释直接写着"APM003_PayBillMro"（复制粘贴时连注释都没改），是比字段声明重复更直接的证据。

## 2 生命周期与源码深读

### 2.1 应付侧不存在ARM式两层结构——两条互斥入口的源码证据

```
PUM020_PurchaseInvoiceBusiness.TransferPayAble(mst, fAudit)  [L1779-1867]
  过滤 lstItem1：fIsAPBill==false && fPoItemID!=0
  查系统参数 IsAutoAPBill（未开启则整段跳过）
  按物料类型判断 fIsUpdQty（是否影响库存数量）：
    fIsUpdQty==false 且 fIsChkToARBill==true 且 未结算量>0
      → feeInvDto → GenPayAble(feeInvDto, fConfig.fContVal)  【伪代码提炼，逐字源码见L1840-1852】
         fContVal=="1" → GenPayAble(dto, audit:true)
         fContVal=="2" → GenPayAble(dto, audit:false)
    fIsUpdQty!=false
      → prodInvDto → SettledInvoice(prodInvDto)   ← 走结算路径，更新既有APM008，本册不重复展开
```

```
GenPayAble(mst, fAudit)  [L1869-1919]
  dto = GetPayAbleDto(mst)
  recBiz = provider.GetBusiness<APM001_PayAbleDTO>()
  recBiz.Add(dto)                          ← 真正新增一张APM001，不是更新APM008
  回写发票细表 fIsAPBill=true、fAccumSettMny/fAccumSettNum
  回写发票主表 fOrderAffirm=32
  若fAudit==true → recBiz.Audit(dto)        ← 直接自动审核，无人工复核
```

**业务翻译**：这段代码是本组最重要的分岔点——同一张采购发票的不同明细行，因为"是否更新库存数量"这一个布尔判断，会走向两条完全不产生交集的代码路径。费用类行走的`GenPayAble`是APM001模块提供的公开`Add`+`Audit`方法，从PUM020模块跨模块调用；存货类行走的`SettledInvoice`最终落到结算引擎更新APM008——两条路径除了都属于"应付确认"这个大类之外，没有共享任何中间状态。

### 2.2 APM001核心方法逐段深读

**Audit（L172-241）**：
```
Audit(entity)
  _businessBase.Audit(entity)  ← 标准审核落库
  若 fAPBillType=="AP-Inter"：
    ModuleLoader.LoadModule("APM003_PayBill.Business","APM003_PayBillBusiness","TransferPayBill",...)
    ← 进程内动态加载并调用APM003的TransferPayBill，自动生成付款单
  若 fDealingsSrcType=="6"：
    查关联采购订单明细的预付款余额 fPrepaymentsTrAmt-fAccmRevTrAmt
    对有余额的应付行 → OffsetCommon.ExecuteAutoOffset(...)  ← 自动核销预付款
    核销失败 → 直接return失败，阻断审核结果的返回（但_businessBase.Audit已经落库，是否需要事务回滚未在本次范围内核实，标注为技术风险，见第7章）
```

**UnAudit（L248-282）**：三重闸门，逐字节录：
1. `fCanUnAudit = ...Any((x,y)=>x.fSourceID==entity.Mst.fPayAbleID)`（查`APM003_PayBillItem`关联`APM003_PayBillMst.fDealingsSrcType=="2"`）→ "该应付单存在下游付款单,不可反审核!"
2. `...Any(x=>x.fSourceNo==entity.Mst.fPayAbleCode && x.fIsReded==true)` → "该应付单存在红冲单,不可反审核!"
3. `...Any(x=>x.fPayAbleID==... && SqlFunc.IsNull(x.fRevTrAmt,0)>0)` → "应付单存在核销金额(原币)大于0的明细行,不允许反审核!"

**RedReversal（L1094-1273）**：【伪代码提炼，逐字源码见L1124-1272】
```
RedReversal(model)
  校验：单据存在 → 已审核(fStatusCode==20) → 未红冲(fIsReded!=true)
  构造红冲DTO：复制Mst，fAPBillType="AP-Bill"、fSourceNo=原单号、fStatusCode直接写20（不走Audit流程赋值）
  明细逐行：fQty=(fQty-fRevQty)×-1，金额同理反算未核销余额部分
  过滤：只保留 fCloseCode==0 且 |fTrAmt|-fRevTrAmt>0 的行 ← 已核销完的行不参与红冲
  若过滤后为空 → 拦截"当前单据数据行已全部结案或核销,不可红冲!"
  Add(新红冲单) → Audit(新红冲单)  ← 红冲单本身走正常Add+Audit方法（不是像PUM003核价那样直接写状态跳过Audit）
  回写原蓝字单 fIsReded=true
  OffsetCommon.ExecuteAutoOffset(...)  ← 尝试自动核销红蓝两单，失败仅提示不阻断（apiResult.status=200201）
```

**业务翻译**：红冲的金额公式`(原金额-已处理金额)×-1`，意味着红冲单据的金额永远等于"还没处理掉的部分"取反，已经核销/结案的部分不会被重复红冲——这是防止红冲把已经走完流程的钱也冲掉的关键设计。

### 2.3 APM002核心方法（对称但联动更简单）

Audit（L140-143）是对基类的**纯直通调用**：`return await _businessBase.Audit(entity);`，没有APM001那套"AP-Inter生成付款单"/"预付款核销"分支。UnAudit的三重闸门措辞与APM001几乎逐字相同（"该其他应付单存在下游付款单,不可反审核!"等），说明这段校验代码是从APM001复制过来改了名词，而Audit的联动逻辑没有一并复制。

### 2.4 APM003核心方法逐段深读

**Audit（L195-234）**：
```
Audit(entity)
  校验：明细行fRefCode不能为空
  CheckBeforePrint(entity)  ← 打印前置校验，复用打印校验逻辑做审核前校验
  _businessBase.Audit(entity)
  【伪代码提炼，逐字源码见L218-231】
  自动核销代码块整段被注释：
    // if (result.success && entity.Mst.fDealingsSrcType=="2")
    // { ... result = await new OffsetCommon().ExecuteAutoOffset(); ... }
  改为：把AutoOffsetInput构造好放进result.response，交给前端/调用方自行决定要不要触发核销
```

**业务翻译**：这是本组第二个重大发现——付款单正常审核路径不会自动核销，只是把"待核销的参数"打包返回。对照APM001审核时"预付款核销"分支是真实执行`ExecuteAutoOffset`的，付款单这里明确是**注释掉的半成品**，不是从未写过。

**RedReversal（L2262-2465）**：结构与APM001版本几乎对称（金额反算公式一致），差异点：付款单红冲后会额外重建`APM003_PayBillGroup`分组汇总数据（按供应商/部门/员工+银行账户分组，L2417起，摘录见2.6）。

**2.6 付款分组汇总构造逻辑**【伪代码提炼，逐字源码见APM003_PayBillBusiness.cs L2404-2455】
```
按往来对象类型分三组构造 APM003_PayBillGroup：
  fDealingsType==2（供应商）→ GroupBy(采购业务类型+项目+供应商+银行账户) → Sum(fTrAmt)
  fDealingsType==3（部门）  → GroupBy(采购业务类型+项目+部门+银行账户)   → Sum(fTrAmt)
  fDealingsType==4（员工）  → GroupBy(采购业务类型+项目+员工+银行账户)   → Sum(fTrAmt)
```
业务翻译：同一张付款单里可能有多个往来对象/多个项目的付款行，这段逻辑把它们按"付给谁、按什么项目、汇到哪个银行账户"重新聚合，供财务出纳生成实际的转账指令使用，不需要逐行去核对。

### 2.5 APM004核心方法（比预期更独立）

**Audit（L185-201）**：有明细`fRefCode`必填校验+`CheckBeforePrint`前置校验，但审核成功后**直接返回`_businessBase.Audit(entity)`，没有任何后置联动**（不生成核销参数、不重建分组汇总）。

**UnAudit（L210-213）**：**零校验，直通基类**——`return await _businessBase.UnAudit(entity);`，是APM001/002/003三张镖像单据里唯一没有任何反审核闸门的一张。

**DoAction（L445-457）**：只有`CheckBeforePrint`一个case，**没有`RedReversal`、没有`TransferPayBill`类的转单动作**。

**业务翻译**：APM004其他付款单在这组四张单据里是联动最弱的一张——没有红冲入口、反审核没有任何限制。结合1.4"没有对应TransOrder过滤器"的发现，本册倾向于认为APM004不是APM002的正式下游执行单据（不存在"选单转单"关系），而是完全独立手工录入的付款记录，只是恰好和APM002共享往来对象/分组汇总的基础设施。这一结论未能找到反证代码，但也未找到APM002→APM004转单调用的直接证据，如实标注为"高置信度推断，非100%确证"。

## 3 转单机制

### 3.1 APM001→APM003（应付单转付款单）

`APM001TransPayBillFilter.cs`（完整56行，全文摘录）：

```sql
-- 主查询过滤条件
ISNULL(ap.fIsReded,0)=0 AND EXISTS (
  SELECT 1 FROM T_APD_PayAble_Item xx (NOLOCK)
  LEFT JOIN (
    SELECT xx2.fPOItemID, fDeTrAmt=ISNULL(xx2.fPrepaymentsTrAmt,0)-ISNULL(xx2.fAccmRevTrAmt,0)
    FROM T_PUD_Purchase_Order_Item xx2 (NOLOCK)
    WHERE ISNULL(xx2.fPrepaymentsTrAmt,0) > ISNULL(xx2.fAccmRevTrAmt,0)
  ) xx3 ON xx.fPOItemID=xx3.fPOItemID
  WHERE ap.fPayAbleID=xx.fPayAbleID AND ISNULL(xx.fCloseCode,0)=0
    AND ISNULL(xx.fTrAmt,0)-ISNULL(xx.fPayTrAmt,0)-ISNULL(xx3.fDeTrAmt,0) >0
)

-- 明细级过滤条件（MstDtlQry时）
ISNULL(api.fCloseCode,0)=0 AND ISNULL(api.fTrAmt,0)-ISNULL(api.fPayTrAmt,0)
  - CASE WHEN apo.fDeTrAmt < 0 THEN 0 ELSE ISNULL(apo.fDeTrAmt,0) END >0
```

字段映射与业务翻译：可转付款金额 = 未付金额（`fTrAmt-fPayTrAmt`）− 对应采购订单行仍未抵扣的预付款余额（`fPrepaymentsTrAmt-fAccmRevTrAmt`，且负数视为0不倒贴）。这条SQL把"预付款优先抵扣"这条内控规则直接刻进了转单可选范围，不给操作人选择绕过的空间——想转的金额里如果含有该走预付款抵扣的部分，系统直接把这部分从可转金额里剔除。

### 3.2 APM003.TransferPayBill/GenPayBill（应付→付款的落地实现）

`GenPayBill(PayAbleTransRequest entity, APM003_Common _apmCommon)`（L1027起，方法体较长，核心步骤）：【伪代码提炼，逐字源码见L1027起】
```
GenPayBill(entity, common)
  接收 entity.APM001_PayAbleMst / APM001_PayAbleItem 列表（注意：入参类型硬编码为APM001结构，
    这意味着这条转单路径的入口类型只认APM001，APM008暂估应付若要走这条路径需要先被适配成同结构，
    具体适配点未在本组代码范围内确认，标注为知识边界）
  按供应商/部门/员工分组构造付款单主表+明细
  写入 APM003_PayBillMst/Item
  同步构造 APM003_PayBillGroup 分组汇总记录
```

### 3.3 APM002→APM004：未找到对应转单基础设施（本组最重要的负向发现）

全仓库搜索确认：
- `Business\APM\APM002_OthPayAble\` 下没有 `TransOrder` 目录
- `APM004_OthPayBillBusiness.DoAction` 只有`CheckBeforePrint`一个case，没有`TransferOthPayBill`一类的方法
- `APM004_OthPayBillBusiness.UnAudit` 零校验（2.5已述），意味着即使真的存在下游关联，代码也没有去检查

**结论**：与APM001↔APM003（明确的TransOrder过滤器+TransferPayBill+预付款抵扣计算三件套）相比，APM002↔APM004之间**没有对等的转单基础设施**。二开时如果需要给"其他应付"和"其他付款"建立转单关系，现有代码没有可直接复用的过滤器模板，需要新写，不能照抄APM001的模式假设它已经支持。

## 4 审核联动全景

| 单据 | 审核联动 | 启停状态 |
|------|----------|----------|
| APM001 | `fAPBillType=="AP-Inter"`→动态加载APM003.TransferPayBill生成付款单 | 活跃 |
| APM001 | `fDealingsSrcType=="6"`→自动核销预付款余额 | 活跃 |
| APM002 | 无 | — |
| APM003 | 明细`fRefCode`必填校验+`CheckBeforePrint` | 活跃 |
| APM003 | 审核后自动核销 | **已停用**（代码整段注释，只返回参数不执行） |
| APM004 | 明细`fRefCode`必填校验+`CheckBeforePrint` | 活跃 |
| APM001/002/003 | RedReversal后`OffsetCommon.ExecuteAutoOffset`尝试自动核销 | 活跃（失败不阻断） |
| APM004 | RedReversal | **不存在此DoAction，非"停用"而是从未实现** |

## 5 Controller与DoAction端点表

| 模块 | DoAction | 业务含义 |
|------|----------|----------|
| APM001 | GetCurrencyDataSource/GetVendorDataSource/GetDepartmentDataSource/GetEmployeeDataSource | 往来对象/币别开窗数据源，联动设置汇率、精度、默认税码 |
| APM001 | GetItemExchangeDataSource | 明细行汇率批量计算 |
| APM001 | TransOrderQuery | 转单查询包装 |
| APM001 | GetLocalCurrencyRate | 批量获取本位币/第二本位币汇率与默认税码 |
| APM001 | RedReversal | 红冲，见2.2 |
| APM001 | GetProdPricePer | 物料单价换算比例 |
| APM002 | RedReversal | 红冲，逻辑与APM001对称 |
| APM003 | TransferPayBill | 应付单/暂估应付转付款单，见3.2 |
| APM003 | TransferAttach | 附件转移 |
| APM003 | PoOrderTransferPayBill | 采购订单直转付款单（公司间场景） |
| APM003 | CheckBeforePrint/GetPrintTmplBeforePrint | 打印前置校验与模板获取 |
| APM003 | RedReversal | 红冲，见2.4 |
| APM004 | CheckBeforePrint | 打印前置校验，**是本模块唯一的自定义DoAction** |

## 6 二开指南

**扩展点清单**：
- 若要给APM004补上"从APM002选单转单"能力，需要新写TransOrder过滤器（参照`APM001TransPayBillFilter`结构）与对应的`DoAction`分支，不能假设现有代码已支持。
- APM003审核后自动核销的注释代码块（2.4）如果要重新启用，需要先确认当年注释掉的原因（无commit信息可查，本组未能确认），不要不加评估就直接取消注释上线。
- 往来对象四分类（`fDealingsType`）是应收应付共用的编码，扩展新的往来对象类型时要同步检查ARM侧是否有依赖同一套编码的逻辑。

**开发约束（铁律）**：
- 不要假设APM001和APM002、APM003和APM004是完全对称的镖像模块——本组已确认联动逻辑、转单基础设施两方面均不对称，改动前先确认目标模块自己的代码，不要照抄"镖像模块"的实现。
- `T_APD_PayBill_Group`/`T_APD_PayBill_Mro`被APM003/APM004两处本地重复声明指向同一张表，改表结构必须同步改两处声明。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 审核核销失败时的事务一致性未明确 | APM001.Audit（L200-236） | `_businessBase.Audit(entity)`已落库审核状态，随后核销失败直接return——审核状态是否连带回滚未在本组代码范围内确认外层事务边界，标注为待核实风险 |
| 付款单自动核销被静默禁用 | APM003.Audit（L218-231） | 前端/使用者如果不知道这段代码被注释，可能误以为审核后已自动核销，导致核销台账长期挂账 |
| GenPayBill入参类型硬编码为APM001结构 | APM003_PayBillBusiness.cs L1027起 | 暂估应付APM008走向付款单的路径未在本组确认，可能存在额外适配层，二开时需先确认清楚再改动 |
| APM004反审核零校验 | APM004_OthPayBillBusiness.UnAudit（L210-213） | 与APM001/002/003的多重闸门不对称，若业务侧认为其他付款单也需要类似保护，需要补充校验代码，不能假设框架层已兜底 |

## 8 跨模块影响点

- 存货类应付路径直接影响采购链已讲过的暂估应付`APM008_APBill`（PUM005/006生成，PUM021/025结算更新）——本组的APM001/APM002/APM003/APM004都是这条链路之外、独立发起的应付/付款单据，改动PUM020的`TransferPayAble`分流条件会直接影响到底走哪条本组路径。
- 预付款抵扣计算依赖采购订单明细`fPrepaymentsTrAmt`/`fAccmRevTrAmt`，是采购链PUM004采购订单的字段，二开改动采购订单预付款逻辑时要同步检查本组的转单过滤器和核销分支是否受影响。
- 核销引擎`OffsetCommon`是应收应付共用（销售链已确认镶像结构），本组APM001/002/003的自动核销调用与ARM侧调用是同一套引擎，改动核销规则会同时影响应收应付两侧。

对应《全局精髓与模块关联册》条目：暂估机制、范式9（采购/销售不能相互类推）在应付/应收侧的再验证、范式13（表面统一模式两侧实现策略不同，本组新增APM002↔APM004无转单基础设施的实例）（财务链收尾后填入具体编号）。

## 附录 实体速查表

### APM001_PayAbleMst（主表，68字段，节选）

| 字段 | 中文注释 |
|------|----------|
| fBukrs | 公司 |
| fPayAbleCode | 应付单号 |
| fPayAbleDate | 应付日期 |
| fIsInit | 期初标记 |
| fAPBillType | 单据类型 |
| fIsReded | 是否红冲过 |
| fCurrCode/fCurrRate/fSndCurrRate | 币别/汇率/第二本位币汇率 |
| fIsTransfer/fTranStatus/fTargetNo | 抛转标记/状态/抛转单号 |
| fSourceNo | 来源单号 |
| fDealingsSrcType | 来源类型 |
| fPurSettledID | 结算单ID |
| fOrderAffirm | 确认标志 |

### APM001_PayAbleItem（明细，114字段，节选）

| 字段 | 中文注释 |
|------|----------|
| fPuInvoicesID/Code/Seq/ItemID | 来源采购发票主表/单号/序号/明细ID |
| fDealingsType | 往来对象类型（2供应商/3部门/4员工） |
| fVdrID/fDepartID/fEmpID | 往来对象三选一 |
| fQty/fBaseQty/fUnitCode | 数量/基本单位数量/单位 |
| fPrice/fNetPrice/fTaxRate | 单价/不含税单价/税率 |
| fPayQty/fBasePayQty/fPayTrAmt/fPayAmt/fPaySndAmt | 累计已付（数量/基本数量/原币/本币/第二本币） |
| fRevQty/fBaseRevQty/fRevTrAmt/fRevAmt/fRevSndAmt | 累计已核销（同上五个维度） |
| fAccmRevTrAmt（IsIgnore） | 关联采购订单行累计预付款核销额，不落库 |
| fCloseCode | 结案标记 |

### APM003_PayBillMst/Item（69+127字段）与Group/Mro汇总表

结构与APM001对称，额外增加`fPayBillType`（PAY-Bill正常/红冲变体）、`APM003_PayBillGroup`（按供应商/部门/员工+银行账户分组汇总，见2.6）、`APM003_PayBillMro`（同结构第二张汇总表，本次未确认"Mro"具体缩写含义，如实留白）。

### APM002_OthPayAbleMst/Item、APM004_OthPayBillMst/Item

字段结构与APM001/APM003基本对称（往来对象四分类、三币精度、累计付/核销字段组），差异集中在联动代码而非字段本身，详见第2、3章。
