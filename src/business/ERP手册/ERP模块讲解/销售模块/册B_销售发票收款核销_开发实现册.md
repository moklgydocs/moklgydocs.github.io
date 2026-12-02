# 销售发票收款核销 · 开发实现册

SDM024_SalesInvoice ｜ ARM004_RecvBill ｜ ARM006_OffSet（核销引擎OffsetCommon）

> 销售链v4.0重写至此收尾。

![销售模块功能菜单](../../ERP模块菜单图片/销售模块.png)

![销售模块业务流程图](../../流程图/销售模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《销售发票收款核销 · 业务与设计册》与《全局精髓与模块关联册》（销售链收尾后产出）。

## 1 数据实体与表结构

### 1.1 四张关键表，两套不同体系

| 模块 | 主表 | 明细表 | 真实物理表名 |
|------|------|--------|-------------|
| SDM024发票 | SDM024_SalesInvoiceMst | SDM024_SalesInvoiceItem | `t_SDD_Sales_Invoice` / `T_SDD_Sales_Invoice_Item` |
| ARM008暂估应收（上游，SDM005自动生成） | ARM008_ARBill | T_ARD_ARBill_Item | `T_ARD_ARBill_Master` / 同名Item |
| ARM002正式应收单（发票审核生成） | ARM002_ARAbleMst | ARM002_ARAbleItem | `T_ARD_ARAble` / `T_ARD_ARAble_Item` |
| ARM004收款单 | ARM004_RecvBillMst | ARM004_RecvBillItem | `T_ARD_ReceiveBill` / `T_ARD_ReceiveBill_Item` |
| ARM006核销单 | — | — | `T_APAR_Verify` / `T_APAR_Verify_Item` / `T_APAR_Verify_Detail`（AR/AP共用） |

**表名规律提示**：暂估应收（ARM008）的表名前缀`T_ARD_ARBill`，正式应收单（ARM002）的表名前缀`T_ARD_ARAble`——两个前缀肉眼相似度很高（ARBill vs ARAble），写SQL/查数据时极易混淆，务必对着真实表名核对，不能凭记忆。

### 1.2 SDM024_SalesInvoiceMst关键字段（区分落库/IsIgnore）

| 字段 | 落库/IsIgnore | 含义 |
|------|---------------|------|
| fSaleInvoiceID | 落库，主键自增 | 发票主键 |
| fSISrcType | 落库 | 来源类型10/20 |
| fIsRed | 落库 | 红字标记 |
| fIsARBill | 落库 | 是否已生成应收单 |
| fBukName/fCustCode/fSaTypName/fDepartCode/fDepartName/fSalerCode/fInvoiceTypeDesc/fCurrName/fSettleCode/fSettleName/fSISrcTypeDesc | IsIgnore | 展示用中文名，不落库 |
| fTotalTrAmt/fTotalAmt/fTotalNetAmt等九组金额 | 落库 | 三币×含税/未税/税额组合 |
| fTargetNo | 落库 | 抛转单号 |

### 1.3 ARM004_RecvBillItem核销字段组（三币）

fRevQty/fBaseRevQty/fRevTrAmt/fRevAmt/fRevSndAmt——红冲时用于计算"数量-已核销数量"的差值（见3.3代码摘录）。另有fPayRate字段（付款比例，明细级），此前事实库未提及。

### 1.4 ARM002_ARAbleItem字段组对照ARM004

| 用途 | ARM002字段 | ARM004字段 |
|------|-----------|-----------|
| 已收款登记 | fPayQty/fPayAmt/fPayTrAmt/fPaySndAmt/fBasePayQty | （无对应，ARM004是发起方） |
| 已核销登记 | fRevQty/fRevAmt/fRevTrAmt/fRevSndAmt/fBaseRevQty | fRevQty/fRevAmt/fRevTrAmt/fRevSndAmt/fBaseRevQty（同名对称） |

两张表的核销字段组命名完全对称，这不是巧合——是`OffsetCommon`引擎按统一模式回写两侧的直接产物（见4.3）。

## 2 生命周期与源码深读

### 2.1 SDM024发票Add：双路径回写（L58-75）

```csharp
[CusAction(nameof(AddAop))]
public async Task<ApiResult> Add(SDM024_SalesInvoiceDTO entity)
{
    ApiResult result = await _businessBase.Add(entity);
    if (!result.success) return result;
    if (entity.Mst.fSISrcType.Equals("10")) await UpdateSOOrder(entity);
    if (entity.Mst.fSISrcType.Equals("20")) await UpdateARBill(entity);
    return result;
}
```
（`SDM024_SalesInvoiceBusiness.cs` L58-75，逐字摘录）

业务翻译：无论走哪条来源路径，落库本身都是标准Add，区别只在落库后触发哪个回写方法。`fSISrcType="10"`意味着这批发票行是直接从销售订单选出来的（尚未经过暂估应收环节，理论上出库单Post时其实已经生成了暂估应收——这条路径其实是"绕过暂估应收直接对订单开票"，和"20"路径最终都会touch到暂估应收明细，但触发方向不同，见下）。

### 2.2 UpdateSOOrder：FIFO消耗式核对暂估应收（L968-1067）

```
UpdateSOOrder(entity, oper=1)
  按fSalesOrderRecordID分组取发票行
  对每个订单明细：
    累加soitem.fAccumInvoiceNum / fAccumInvoiceAmt（oper控制加/减，Delete传-1）
    取该订单明细关联的暂估应收明细列表，按fCDate升序排列
    fInvQty = 本次开票数量（oper=1时取累计后的总量，用于逐行分配）
    遍历暂估应收明细：
      若该行剩余量(fQty-fChkQty) >= 待分配量 → 全部计入该行的fChkQty，break
      否则 → 该行fChkQty吃满，剩余量结转到下一行继续分配
    金额分配同理，独立于数量分配，各自维护fChkTrAmt/fChkAmt/fChkSndAmt
  更新soItems、arBillItems两张表
```
【伪代码提炼，逐字源码见`SDM024_SalesInvoiceBusiness.cs` L968-1067】

业务翻译：这是一套典型的"先进先出消耗计数"算法，和采购侧PUM020发票消耗暂估的FIFO逻辑（按fCDate排序逐行扣减fUnRevQty）结构上是镜像的，只是这里消耗的字段叫`fChkQty`/`fChkAmt`（"核对"）而不是`fUnRevQty`（"未核销"），命名体系不统一，读代码时不能靠字段名猜测对方模块的对应字段。

### 2.3 UpdateARBill：直接定位式核对（L1074-1102）

```csharp
private async Task UpdateARBill(SDM024_SalesInvoiceDTO entity, int oper = 1)
{
    var arItemIds = entity.lstItem1.Select(x => x.fSourceItemID).Distinct().ToList();
    var arItems = await _operServices.Db.Queryable<T_ARD_ARBill_Item>()
        .Where(x => arItemIds.Contains(x.fRecordID)).ToListAsync();
    // ...对每个arItem: fChkQty += oper * 对应发票行的fQty求和，fChkAmt同理
    // 再反向汇总到soItems.fAccumInvoiceNum / fAccumInvoiceAmt
}
```
（`SDM024_SalesInvoiceBusiness.cs` L1074-1102，结构摘录，字段名与源码一致）

业务翻译：`fSISrcType="20"`路径因为发票行本身就带着`fSourceItemID`（来源就是选中的暂估应收明细行ID），不需要像2.2那样按日期排序做FIFO分配，直接按ID一一对应累加即可——这条路径更"精确"，2.2路径更"批量"，两者殊途同归但实现方式完全不同，不是同一段代码的两个分支。

### 2.4 GenerateArable：正式应收单的条件生成（L636-741）

```
GenerateArable(invoiceDTO)
  cval = 系统参数["AccountsRecAble"]
  若 cval != "1" → 直接返回success=true，不生成任何数据
  否则：
    构造ARM002_ARAbleMst：fARBillType="AR-Bill"，fSourceNo=发票号，fDealingsSrcType="5"
    逐行Adapt发票明细为ARM002_ARAbleItem，回填来源ID等字段
    调用ARM002业务的Add()落库
```
【伪代码提炼，逐字源码见`SDM024_SalesInvoiceBusiness.cs` L636-741】

业务翻译：这是本组最关键的一处条件分支——正式应收单不是发票审核必然的产物，是否生成完全取决于`AccountsRecAble`这个系统参数。二开或排障时，"发票审核了但没看到应收单"，第一反应应该是查这个参数，不是去查Add方法有没有报错。

### 2.5 Audit：审核后立即尝试生成正式应收单（L143-155）

```csharp
public async Task<ApiResult> Audit(SDM024_SalesInvoiceDTO entity)
{
    // 查库存最新的mst/items（不信任传入entity的旧数据）
    ApiResult result = await _businessBase.Audit(entity);
    if (!result.success) return result;
    result = await GenerateArable(dto);   // 见2.4
    return result;
}
```
（`SDM024_SalesInvoiceBusiness.cs` L143-155，逐字摘录，注释为业务翻译补充）

### 2.6 UnAudit：正式应收单存在即硬拦截（L163-176）

```csharp
[CusTrans]
public async Task<ApiResult> UnAudit(SDM024_SalesInvoiceDTO entity)
{
    var tranBill = await _operServices.Db.Queryable<ARM002_ARAbleItem>()
        .Where(x => x.fSaleInvoiceID == entity.Mst.fSaleInvoiceID).ToListAsync();
    if (tranBill.Count > 0)
    {
        result.msg = _locator.GetResByLangPara("该销售发票已生成应收单 %0 ，不允许反审核!", firstTranBill.fARAbleCode);
        return result;
    }
    return await _businessBase.UnAudit(entity);
}
```
（`SDM024_SalesInvoiceBusiness.cs` L163-176，逐字摘录）

业务翻译：这是**后端硬拦截**（不是前端权限位）——直接查ARM002_ARAbleItem表有没有关联行，查到就return失败，不给UnAudit基类方法任何执行机会。结合2.4，如果`AccountsRecAble`没开、正式应收单从未生成过，这道拦截形同虚设，UnAudit会一路通过——**这道红线的实际生效与否，间接取决于另一个系统参数的状态**，这一点此前的事实库没有记录过。

### 2.7 RedReversal：新增+审核+双结案四步（L748-817）

```
RedReversal(model)
  查询原发票mst/items
  构造新DTO：Mst所有金额字段×-1、fIsRed=true、fSaleInvoiceID/Code清空（等Add重新生成）
  Items所有金额字段×-1
  Add(新DTO)                      → 触发2.1-2.4整套逻辑
  Audit(新DTO)                    → 再触发一次GenerateArable
  CloseInvoice(新DTO)              → 红字发票结案（fCloseCode=40）
  CloseInvoice(原model)            → 蓝字发票结案（fCloseCode=40）
```
【伪代码提炼，逐字源码见`SDM024_SalesInvoiceBusiness.cs` L748-817】

业务翻译：红冲不是"改一条记录的符号"，是走完整的Add→Audit生命周期新建一张单据，这意味着红冲发票会**再触发一遍**暂估应收核对、正式应收单生成的全部逻辑——如果`AccountsRecAble`在两次操作之间被人改过配置，蓝字和红字发票对应式应收单的生成情况可能不一致，这是一个隐藏的时序风险点。

### 2.8 ARM004收款单：三类挂账对象的统一回写方法ReWritePreDoc（L424-666）

```
ReWritePreDoc(mst, items, items_Old, operateEnum)
  若 mst.fDealingsSrcType=="0"（挂账正式应收单场景）：
    按fSourceItemID定位ARM002_ARAbleItem，回写fPayQty/fPayAmt等（Delete做减法，Update做"减旧加新"）
    额外UPDATE T_ARD_ARAble主表的fOrderAffirm字段（订单确认状态清空，触发重新确认）
  若 items里有fSaleInvoiceItemID非0的行（挂账发票场景）：
    按fSaleInvoiceItemID定位SDM024_SalesInvoiceItem，回写fPayBillNum/fPayBillAmt
  若 items里有fSalesOrderRecordID非0的行（挂账订单场景）：
    若该行fPrePay==2（预收款）→ 回写订单的fPrepaymentsNum/fPrepaymentsAmt/fPrepaymentsTrAmt
    否则 → 回写订单的fPayBillNum/fPayBillAmt
    进一步：若订单明细"已收款+预收款-应收金额<0" → 清空订单主表fOrderAffirm（触发重新确认）
```
【伪代码提炼，逐字源码见`ARM004_RecvBillBusiness.cs` L424-666】

业务翻译：一张收款单的一行明细，只会落在"应收单/发票/订单"三者之一（由该行到底填了哪个来源ID决定），三段逻辑各自独立执行，不是"同时都做"。预收款（`fPrePay==2`）是三种场景里唯一会绕开常规累计字段、改记到专门的预收款字段组的特殊分支——这是销售侧"预收账款"业务在代码层面的落地点。

### 2.9 ARM004红冲：只冲未核销余额（L1811-1857，验证事实库结论准确）

```csharp
item.fQty = (item.fQty.ObjToDecimal() - item.fRevQty.ObjToDecimal()) * -1;
item.fAmt = (item.fAmt.ObjToDecimal() - item.fRevAmt.ObjToDecimal()) * -1;
item.fNetAmt = Math.Round(item.fAmt / (1 + item.fTaxRate / 100), fFCPrecision, MidpointRounding.AwayFromZero);
```
（`ARM004_RecvBillBusiness.cs` L1814-1821，逐字摘录）

业务翻译：红冲金额=（原金额-已核销金额）×-1，即只冲还没被核销掉的那部分余额，已核销的部分不受影响——这条事实库记录的结论本次从源码逐行核对，准确无误，未发现偏差。红冲前还有两道前置闸门（L1747-1759）：未审核不可红冲、已红冲不可再红冲；红冲后有数据行闸门（L1858-1864）：全部结案或核销完的行会被过滤掉，过滤后一行不剩就拦截"当前单据数据行已全部结案或核销,不可红冲!"。

红冲流程本身也是Add→Audit两步（L1868-1878），红冲成功后自动触发一次核销引擎调用（`OffsetCommon().ExecuteAutoOffset`，`Operation=APMOperationType.ReceiveBillRedReverse`，L1896），核销失败不阻断整体流程，只把结果状态改成200201并提示"生成红冲收款单成功,但当前单据核销不成功，请手工核销!"——这条"失败不阻断"的设计和事实库记录的"红冲后自动核销（失败不阻断）"完全一致。

## 3 转单机制

### 3.1 SDM004→SDM024（订单直转发票，fSISrcType=10）

`TransferOrderFromSO`方法（L329-465）：先按`fInvoiceType`（发票类型，从税率表`T_PUB_Tax`反查）分组，同一批只能生成同一发票类型的发票；逐组构造发票行，`fQty = soItem.fQty - (soItem.fAccumInvoiceNum ?? 0)`——即"订单数量减去已开票数量"作为默认可开票数量，业务翻译：默认量取的是"应开-已开"的差额，不是订单原始数量，防止超额开票。

### 3.2 ARM008→SDM024（暂估应收转发票，fSISrcType=20）

`TransferOrderFromAR`方法（L472-629）：字段映射表（节选）：

| 暂估应收字段（源） | 发票字段（目标） | 说明 |
|-------------------|------------------|------|
| arItem.fQty - arItem.fChkQty | item.fQty | 未核对数量作为默认开票量 |
| arItem.fTrAmt - arItem.fChkAmt | item.fTrAmt | 未核对金额作为默认开票金额 |
| arbill.fARBillType == "AR-RET" | mst.fIsRed = true | 红字暂估应收转出的发票自动标红 |

业务翻译：这条路径把"暂估应收还剩多少没开票"直接算出来作为开票默认值，业务人员一般不需要手工改这个数量，除非有意分批开票。

## 4 审核联动全景

| 单据 | 审核触发的联动 | 启停状态 |
|------|---------------|----------|
| SDM024发票 | GenerateArable生成正式应收单 | 活跃，但受AccountsRecAble开关控制（半启用） |
| ARM004收款单 | Post阶段联动核销引擎（`FinTypeCode=AR`） | 活跃 |
| ARM006核销单 | Post显式调用共享批量过账方法 | 活跃 |
| ARM004红冲 | RedReversal末尾自动调核销引擎 | 活跃，失败不阻断整体红冲结果 |

## 5 Controller与DoAction端点表

| 单据 | DoAction名称 | 业务含义 |
|------|--------------|----------|
| SDM024 | TransferOrderFromSO | 销售订单直转发票 |
| SDM024 | TransferOrderFromAR | 暂估应收发票转销售发票 |
| SDM024 | RedReversal | 发票红冲 |
| SDM024 | GetProdDataSource | 开窗物料数据源，附带精度/单位换算/价格单位设置 |
| ARM004 | TransferPayBill | 从正式应收单转收款单 |
| ARM004 | SOTransferRecvBill | 从销售订单直转收款单（预收款场景常用） |
| ARM004 | RedReversal | 收款单红冲 |
| ARM006 | （无自定义DoAction，全部走标准Action） | Delete特别改走`OffsetCommon.DeleteVerifyAsync`，不是标准删除 |

## 6 二开指南

1. **改暂估应收消耗逻辑前，先确认改的是UpdateSOOrder还是UpdateARBill**——两条路径的触发条件（`fSISrcType`）和实现方式（FIFO排序分配 vs 直接ID定位）完全不同，改一处不会自动同步到另一处。
2. **判断"正式应收单为什么没生成"，先查`AccountsRecAble`系统参数**，不要直接怀疑`GenerateArable`方法本身。
3. **不要把ARM008（暂估应收，`ARBill`）和ARM002（正式应收，`ARAble`）当同一实体处理**——表名、字段结构、业务语义都不同，二开加字段时要先确认改的是哪一张表。
4. **核销引擎`OffsetCommon`是AR/AP共用代码**，改动前必须搜索`FinTypeCode`的所有取值分支，确认AR/AP两侧都覆盖到，不能只测销售侧。
5. **红冲不是就地改数据**，是完整的Add→Audit生命周期，任何依赖"红冲只是加一条负数记录"假设的定制开发都会踩坑。

## 7 技术风险

- **NOLOCK脏读**：`UpdateSOOrder`/`UpdateARBill`里查询暂估应收明细、订单明细均带`With(SqlWith.NoLock)`，高并发多张发票同时核对同一张暂估应收单时，理论上存在脏读窗口，需要业务上避免同一张暂估应收被并发开票。
- **参数依赖的隐性分支**：`AccountsRecAble`这类系统参数直接决定核心业务对象是否生成，属于"业务逻辑被配置项接管"的典型模式，测试环境和生产环境配置不一致会导致行为完全不同，上线前必须核对。
- **精度处理分散**：三币精度计算（`SetAPBillCurrPrecision`/`SetPrecision`）在SDM024和ARM004里各有一份独立实现，两处如果精度取值逻辑不同步会导致同一笔业务在发票和收款环节四舍五入结果不一致。
- **红冲的重复副作用**：红冲触发完整Add→Audit流程，意味着任何挂在Add/Audit上的其他联动（如本组的暂估核对、正式应收单生成）都会在红冲时再执行一次，二开加新联动时要考虑红冲场景是否需要跳过或做镜像处理。

## 8 跨模块影响点

- **对SDM005（销售出库单）的影响**：暂估应收（ARM008）由SDM005生成，本组的核对消耗（`fChkQty`/`fChkAmt`）直接改这张表的数据，SDM005侧如果改动暂估应收的生成逻辑（如字段结构调整），本组的UpdateSOOrder/UpdateARBill必须同步核对。
- **对SDM004（销售订单）的影响**：`fAccumInvoiceNum`/`fAccumInvoiceAmt`/`fPayBillNum`/`fPayBillAmt`/`fPrepaymentsNum`/`fPrepaymentsAmt`等累计字段均由本组回写，订单侧的信用额度释放（`fRemainCredit`相关逻辑）间接依赖这些字段的准确性。
- **对APM（应付）模块的影响**：核销引擎`OffsetCommon`物理上放在APM命名空间下，AP侧任何对`OffsetCommon`公共方法签名的改动，都会直接影响本组ARM004/ARM006的调用方式，属于强耦合，不是"各自独立的模块恰好用了同一段代码"。
- **对总账/凭证模块的影响**：正式应收单（ARM002）和收款单（ARM004）的审核/过账是凭证生成的触发点之一，本组任何跳过Audit走"直接落库"的定制逻辑都会导致凭证缺失。

对应《全局精髓与模块关联册》条目：暂估机制、核销引擎、物理表按业务语义复用（ARBill vs ARAble的命名近似陷阱，销售链收尾后填入具体编号）。

## 附录 实体速查表

### SDM024_SalesInvoiceMst（节选，落库字段）

fBukrs、fSaleInvoiceID(PK)、fSaleInvoiceCode、fSaleInvoiceDate、fCustID、fCustName、fSaTypCode、fDepartID、fSalerID、fSalerName、fIsRed、fInvoiceType、fRemark、fCurrCode、fSettleID、fTermsID、fTermsCode、fTermsName、fCurrRate、fSndCurrRate、fTotalNetTrAmt、fTotalTrAmt、fTotalTaxTrAmt、fTotalQty、fTotalAmt、fTotalTaxAmt、fTotalNetAmt、fTotalSndAmt、fTotalNetSndAmt、fIsTransfer、fTranStatus、fARCode、fSourceNo、fSISrcType、fTargetNo、fIsARBill、fIsTurnOrder

### ARM004_RecvBillItem（节选，落库字段，含核销字段组）

fRevBillItemID(PK)、fRevBillID、fSeqNo、fSourceID、fSourceItemID、fSaleInvoiceID、fSaleInvoiceItemID、fPrePay、fVdrID/fCustID、fProdID、fBaseQty、fQty、fPrice/fNetPrice、fTaxCode/fTaxRate、fTrAmt/fNetTrAmt/fTaxTrAmt、fAmt/fNetAmt/fTaxAmt、fSndAmt/fNetSndAmt/fTaxSndAmt、fRevQty/fBaseRevQty/fRevTrAmt/fRevAmt/fRevSndAmt、fSalesOrderID/fSalesOrderRecordID、fARAbleItemID/fARAbleID、fPayRate

### ARM002_ARAbleItem（节选，落库字段，含收款/核销双字段组）

fARAbleItemID(PK)、fARAbleID、fSaleInvoiceID/fSaleInvoiceItemID、fSourceID/fSourceItemID、fCustID、fProdID、fBaseQty/fQty、fPrice/fNetPrice、fTaxRate、fTrAmt/fNetTrAmt/fAmt/fNetAmt/fTaxTrAmt/fTaxAmt/fSndAmt/fNetSndAmt/fTaxSndAmt、fPayQty/fBasePayQty/fPayTrAmt/fPayAmt/fPaySndAmt、fRevQty/fBaseRevQty/fRevTrAmt/fRevAmt/fRevSndAmt、fSalesOrderID/fSalesOrderRecordID、fDealingsSrcType

### T_APAR_Verify / _Item / _Detail（核销引擎数据落点，AR/AP共用表结构）

三张表分别对应核销单主表、核销行、核销明细，具体字段结构与APM侧共用，不因AR/AP而分裂成两套表——这也是"应收应付同引擎"结论的表结构层面证据。
