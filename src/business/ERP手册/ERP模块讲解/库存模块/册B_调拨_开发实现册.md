# 调拨 · 开发实现册

INV003_Transfer

![库存模块功能菜单](../../ERP模块菜单图片/库存模块.png)

![库存模块业务流程图](../../流程图/库存模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《调拨 · 业务与设计册》与《全局精髓与模块关联册》（库存链收尾后产出）。

## 1 数据实体与表结构

### 1.1 三层表结构（不是一张表）

调拨单不是"一张表打天下"，而是分三层：

| 层次 | 表名 | 角色 |
|------|------|------|
| 业务文档层 | `T_InvD_InvTrMst`（实体`INV003_Transfer`） | 调拨单自己的主表，主键`fDocMstID` |
| 执行文档层 | `T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv` | **与INV001/INV002/INV019共享的同一张物理表**，审核时生成的调出/调入两笔"执行单据" |
| 交易历史层 | `T_InvD_TrHistMst`/`T_InvD_TrHistItem` | 最终库存台账，所有出入库单据过账后都落这里 |

**这是"物理表按业务语义复用"范式的一次延伸，且比此前记录的更精细**：不是INV003自己的主表被复用，是INV003在**审核阶段生成的"执行文档"**复用了INV001/002/019已经在用的那张`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`表。该表目前已确认承载至少7种`fTrType`：`RCT-OTH`（其他入库）、`ISS-OTH`（其他出库）、`ISS-SCR`（报废出库）、`ISS-TR`/`RCT-TR`（调拨一步式）、`ISS-TRIN`/`RCT-TRIN`（调拨分步式/在途），常量定义见`INV003_TransferBusiness.cs`L57-65。

### 1.2 主表关键字段（`INV003_Transfer`，落库字段）

| 字段 | 类型 | 中文注释 | 说明 |
|------|------|----------|------|
| fDocMstID | int | 调拨单ID | 主键，`[IsBillPrimaryKeyIdentifier]` |
| fDocNo | string | 调拨单号 | 业务编号 |
| fTrfType | string | 调拨类型 | WINP/FPTP/FMTM，`[Required]` |
| fSubTrType | string | 调拨类型ID | 子类型 |
| fTrDocType | string | 单据类型 | ONESTEP/TWOSTEPISS/TWOSTEPRCT |
| fPostingDate | DateTime | 记账日期 | `[Required]`，分步式调拨日期先后校验的比较字段 |
| fISPlantID/fRCPlantID | int | 调出/调入工厂ID | 落库；`fISPlantCode`/`fRCPlantCode`等描述字段`[IsIgnore]`不落库 |
| fISBukrs/fRCBukrs | int | 调出/调入公司代码 | 落库，两者不同即触发跨公司期间双重校验 |
| fISLocID/fRCLocID | int | 调出/调入仓库ID | 落库 |
| fISDepartID/fRCDepartID | int | 调出/调入部门ID | 落库，`[Required]` |
| fReason | string | 原因 | 落库 |
| fSourceSys | string | 来源系统 | 落库 |
| fOthOrd/fOthOrdID | string/int | 其他订单号/ID | 落库，分步式调拨用来关联"分步调出单"与"分步调入单" |
| fPost/fPostCode | string/int | 过账状态 | 落库 |
| fStatusCode/fStatus | int/string | 审核状态 | 落库 |
| fPostingYear/fPostingPeriod | string | 会计年度/期间 | 落库 |

`fISPlantCode`/`fISPlantName`/`fISLocCode`/`fISLocName`/`fISDepartCode`/`fISDepartName`及其`fRC`对应版本全部标注`[SugarColumn(IsIgnore = true)]`——这些是查询时临时拼装的展示字段，不落库，落库的只有对应的ID。`fIsLocation`（是否仓位管理）同样`IsIgnore`。

## 2 生命周期与源码深读

### 2.1 三分支路由：`HandleTransferOrder`（L134-152）

```
HandleTransferOrder(entity)
  switch entity.Mst.fTrfType
    "WINP" → HandleWINP(entity)   # 工厂内调拨，L270
    "FPTP" → HandleFPTP(entity)   # 工厂间调拨，L174
    "FMTM" → HandleFMTM(entity)   # 物料转物料，L474
    default → 不处理
```
【伪代码提炼，逐字源码见L134-152】这是Add/Update阶段的主表/明细业务赋值路由，三个分支各自调用`CheckXXXMst`（主表校验）+`HandleXXXItemList`（明细业务赋值），彼此不复用校验逻辑——WINP的`CheckWINPMst`（L311）、FPTP的`CheckFPTPMst`（L214）、FMTM的`CheckFMTMMst`（L504）是三份独立实现，不是共享一个校验方法加类型判断。

### 2.2 明细核心处理：`HandleItemsCore`（L705-948）

这是全文件里最长的方法之一，承担明细行的本位币计算、汇率转换、库存计价三件事：

```csharp
// L717-724 摘录（源码原文，非伪代码）
CurrencyCommon common = new CurrencyCommon();
var currencyList = await common.GetLocalCurrency();
var firstSecondCurr = new List<int> { 1, 2 };
currencyList = currencyList.Where(x => firstSecondCurr.Contains(x.fLocalSeq)).ToList();
ExchangeCommon exchangeCommon = new ExchangeCommon();
StockCommon _common = new StockCommon();
```

业务翻译：调拨明细在保存阶段就要确定本币/第二本币的汇率转换关系（`firstSecondCurr`固定取`fLocalSeq`为1、2的两条本位币记录），这是为跨公司调拨（不同公司可能设置不同本位币）做准备，不是等审核过账才算钱。

### 2.3 真正的计价与库存交换处理器：`INV003TransferProcessor`

`HandleItemsCore`在L859（约）会实例化并调用`new INV003TransferProcessor(Db).HandleItemsCore(entity)`（另有L455、L547两处同名调用，分别对应不同分支）——**注意这是一个独立于主Business文件的Processor类**，物料计价、库存数量处理的核心方法全部在这个类里：

| 方法 | 行号 | 作用 |
|------|------|------|
| `HandleItemsCore` | L81 | Processor类的入口，承接主Business文件传入的DTO |
| `HandleMaterialValuationAndQtyAsync` | L142 | 物料计价方式与数量处理 |
| `GetMaterialTypeWithValuationAsync` | L227 | 取物料类型及其计价方式 |
| `HandleMaterialStockCostAsync` | L258 | 库存成本处理 |
| `GetStockCostList` | L312 | 取库存成本价查询列表 |
| `SetItemfRCInvAmt` | L340 | 设置调入方库存金额 |
| `HandleFPTPRCItems` | L397 | 工厂间调拨调入方明细处理 |
| `SetISSCurrCodeAndInvAmtAsync` | L450 | 设置调出方币别与库存金额 |
| `SetfRCInvSndAmt` | L559 | 设置调入方第二本币金额 |
| `SetfISProdPrice` | L611 | 设置调出方物料价格 |
| `GetCompanyFirstSecondCurrencyAsync` | L682 | 取公司本币/第二本币 |

**这不是"PUM021外壳、PUM025真身"那种归属误判风险**——本Business文件里确实直接调用了这个Processor，调用关系是显式的，不存在隐藏路径，只是提醒：读"调拨怎么算钱"，要打开`INV003TransferProcessor.cs`而不是只在主Business文件里找。

### 2.4 审核后置：一步式/分步式分发（`AuditAfter`，L1939-1961）

```
AuditAfter(entity)
  switch entity.Mst.fTrDocType
    "ONESTEP"    → HandleOneStep(entity)        # L1963
    "TWOSTEPISS" → TwoStepTransferIS(entity)     # L2040
    "TWOSTEPRCT" → TwoStepTransferRC(entity)     # L2000
```
【伪代码提炼，逐字源码见L1939-1961】

`HandleOneStep`（L1963-1991）源码原文核心片段：
```csharp
// L1965-1989 摘录
var issDocMst = new T_InvD_DocMst_Inv();
var issDocLstItems = new List<T_InvD_DocItem_Inv>();
GenISSData(issDocMst, issDocLstItems, entity);
var rctDocMst = new T_InvD_DocMst_Inv();
var rctDocLstItems = new List<T_InvD_DocItem_Inv>();
GenRCTData(rctDocMst, rctDocLstItems, entity);
var issDocMstEntity = await Db.Insertable(issDocMst).ExecuteReturnEntityAsync();
issDocLstItems.ForEach(x => { x.fDocMstID = issDocMstEntity.fDocMstID; });
var insertCount = await Db.Insertable(issDocLstItems).ExecuteCommandAsync();
if (insertCount == 0) { return ApiResult.Failed("审核失败"); }
var rctDocMstEntity = await Db.Insertable(rctDocMst).ExecuteReturnEntityAsync();
rctDocLstItems.ForEach(x => { x.fDocMstID = rctDocMstEntity.fDocMstID; });
insertCount = await Db.Insertable(rctDocLstItems).ExecuteCommandAsync();
if (insertCount == 0) { return ApiResult.Failed("审核失败"); }
```
业务翻译：一步式调拨审核后**同时**插入一笔`fTrType="ISS-TR"`的出库执行单和一笔`fTrType="RCT-TR"`的入库执行单（`GenISSData`/`GenRCTData`分别赋值，常量定义见L62-63），两者共用`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`表结构。任意一次插入失败即返回"审核失败"，但**没有看到显式回滚已插入的另一半**（如出库单插入成功、入库单插入失败），这是一个潜在的数据一致性风险点，详见第7章。

`TwoStepTransferRC`/`TwoStepTransferIS`（L2000-2110）走同样的插入模式，但`fTrType`换成`RCT-TRIN`/`ISS-TRIN`（L64-65常量），并且`TwoStepTransferIS`额外调用`TwoSetpRctGenISSData`把调出方信息写入将来供调入单关联的字段。

### 2.5 跨公司/分步式关键校验（`CheckMst`，L687-696）

```
CheckMst(entity)
  CheckMstMOQWarehouse(entity)       # L389 仓库主数据存在性/状态
  CheckAndGetPeriod(entity.Mst)      # L370 会计期间
  CheckPostingDateTwoStepRCT(entity.Mst)  # L338 分步式日期先后
```
【伪代码提炼，逐字源码见L687-696】

`CheckPostingDateTwoStepRCT`（L338-361）源码原文关键判断：
```csharp
// L345-360 摘录
if (rctTransfer.fDocMstID is null or 0) return ApiResult.Success();
if (rctTransfer.fTrDocType != TWOSTEPRCT) return ApiResult.Success();
var issTranfer = await Db.Queryable<INV003_Transfer>()
    .Where(x => x.fDocNo == rctTransfer.fOthOrd).With(SqlWith.NoLock)
    .FirstRequiredAsync();
if (issTranfer is null)
    return ApiResult.Failed($"分步调出单{rctTransfer.fOthOrd}不存在，或已被删除");
if (rctTransfer.fPostingDate.ObjToDate() < issTranfer.fPostingDate.ObjToDate())
    return ApiResult.Failed($"分步式调入单: {rctTransfer.fDocNo}的记账日期不能小于分步式调出单：{issTranfer.fDocNo}的记账日期！");
```
业务翻译：只对`fTrDocType==TWOSTEPRCT`（分步调入单）生效，靠`fOthOrd`字段反查对应的分步调出单，比较两者记账日期——这是唯一一处显式表达"在途窗口时序约束"的代码，全系统没有专门的"在途状态"字段或表。

`CheckPeriod.CheckPeriodStatus`（独立类文件，`Actions/CheckPeriod.cs`）：
```csharp
if (mst.fISBukrs == mst.fRCBukrs) {
    apiResult = await periodCommon.Valid(mst.fISBukrs.ObjToInt(), mst.fPostingDate.ObjToDate(), FinTypeEnum.MM);
} else {
    apiResult = await periodCommon.Valid(mst.fISBukrs.ObjToInt(), mst.fPostingDate.ObjToDate(), FinTypeEnum.MM);
    if (!apiResult.success) return apiResult;
    apiResult = await periodCommon.Valid(mst.fRCBukrs.ObjToInt(), mst.fPostingDate.ObjToDate(), FinTypeEnum.MM);
    if (!apiResult.success) return apiResult;
}
```
业务翻译：调出公司和调入公司相同只校验一次，不同则两家公司的期间都必须放行，第一家不过直接短路返回，不会浪费一次查询去查第二家——但业务效果等价于"两边都要开着账"。**注意调用方式**：`AuditBefore`/`UnAuditBefore`/`PostBefore`等多处（L2123、L2327、L2802、L3156、L3282）都用`new CheckPeriod().CheckPeriodStatus(entity.Mst).GetAwaiter().GetResult()`——**在异步方法内部用`.GetAwaiter().GetResult()`同步阻塞等待另一个异步方法**，这是已知的ASP.NET Core高并发场景下容易引发线程池饥饿/死锁的反模式，详见第7章技术风险。

### 2.6 仓库权限双向校验（`CheckWarehouse.Valid`，独立类文件）

`Actions/CheckWarehouse.cs`定义了`Valid`和`Valid_new`两个方法，**只有`Valid`被调用**（`INV003_TransferBusiness.cs`L2933、L2936），`Valid_new`全仓库搜索无任何调用点——**是一份写好但从未启用的"备用实现"**，逻辑与`Valid`几乎一致，只是查询方式略有差异（`Valid_new`额外做了`mstList.Count==0`的"未生成调出调入单"判断）。这是本组发现的又一种死代码形态：**同一个类里的两个方法，一个活一个从未被调用**，比"整个类是_old版本"更隐蔽，读代码时要看调用点而不能假设"看起来更完善的那个就是在用的那个"。

`Valid`方法的核心业务规则（源码原文）：
```csharp
// 摘自CheckWarehouse.Valid，postFlag=="post"分支
if (item.fTrType.Contains("RCT") && wareHouse != null && wareHouse.fIsNotIn.GetValueOrDefault())
    return ApiResult.Failed($"工厂{wareHouse.fPlantCode}仓库{wareHouse.fLocCode}禁止入仓，请检查");
// postFlag=="unpost"分支（方向反转）
if (item.fTrType.Contains("RCT") && wareHouse != null && wareHouse.fIsNotOut.GetValueOrDefault())
    return ApiResult.Failed($"工厂{wareHouse.fPlantCode}仓库{wareHouse.fLocCode}禁止出仓，请检查");
```
业务翻译：过账（post）校验入仓权限，反过账（unpost）校验出仓权限——因为反过账相当于把货物"退回原仓库"，方向和过账相反。这条规则如果只读一半（比如只看post分支）会得出错误的理解，必须两个分支对照读。

### 2.7 委外仓与保质期校验（同样在`CheckWarehouse.Valid`内）

```csharp
if (wareHouse != null && wareHouse.fIsOutMake)
    return ApiResult.Failed($"工厂{wareHouse.fPlantCode}仓库{wareHouse.fLocCode}为委外仓，请检查");
if (wareHouse != null && wareHouse.fStatusCode == 0)
    return ApiResult.Failed($"工厂{wareHouse.fPlantCode}仓库{wareHouse.fLocCode}未审核，请检查");
```
业务翻译：调出/调入仓库任何一方是委外仓或未审核状态，直接拦截，不区分post/unpost，是无条件红线。

### 2.8 `OneStepTransfer`空方法（L160-165）——确认的死代码

```csharp
private async Task<ApiResult> OneStepTransfer(INV003_TransferDTO entity)
{
    ApiResult apiResult = new ApiResult() { success = true };
    return apiResult;
}
```
全文件搜索`OneStepTransfer(`只有这一处（方法自身的定义），**没有任何调用点**——是一个只返回成功、什么都不做的空壳方法，与真正承担一步式调拨逻辑的`HandleOneStep`（L1963）是两个完全不同的方法，名字相似容易混淆，不要把这个空方法误认为一步式调拨的入口。

### 2.9 `INV003_TransferBusiness_old.cs`——确认的完全死代码

全仓库搜索`INV003_TransferBusiness_old`仅命中该文件自身的类声明（L32），无任何外部实例化或引用，与`PUM004_PurchaseOrderBusiness_Old.cs`、`INV001_OtherReceiptBusiness_old.cs`、`INV002_OtherIssueBusiness_old.cs`同类，本册不展开其内部逻辑。

## 3 与其他库存单据的关系（本册无传统"转单机制"）

调拨单不像PUM/SDM链那样有上游来源单据（不是从采购申请、销售订单转单生成），是库存模块自主发起的单据，因此没有"转单过滤器SQL"这一节的内容。取而代之，本节记录它与其他INV单据的**执行层共表关系**：

- 审核后生成的执行单据（`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`）与INV001其他入库/INV002其他出库/INV019报废出库**共享同一张物理表**，靠`fTrType`区分（本单据专属取值：`ISS-TR`/`RCT-TR`/`ISS-TRIN`/`RCT-TRIN`）。
- 分步式调拨内部，`TWOSTEPISS`单据与`TWOSTEPRCT`单据之间靠`fOthOrd`/`fOthOrdID`字段互相关联，本质上是"同一个业务事件拆成两张独立INV003单据"，不是主从单据关系。

## 4 审核联动全景

| 联动动作 | 触发条件 | 启停状态 |
|----------|----------|----------|
| 生成ISS/RCT执行单据（一步式） | `fTrDocType=="ONESTEP"` | 活跃（`HandleOneStep`，L1963） |
| 生成ISS-TRIN执行单据（分步调出） | `fTrDocType=="TWOSTEPISS"` | 活跃（`TwoStepTransferIS`，L2040） |
| 生成RCT-TRIN执行单据（分步调入） | `fTrDocType=="TWOSTEPRCT"` | 活跃（`TwoStepTransferRC`，L2000） |
| `OneStepTransfer`空跑 | 无——未被任何路径调用 | **死代码**（L160） |
| `CheckWarehouse.Valid_new`仓库校验 | 无——未被任何路径调用 | **死代码**（`Actions/CheckWarehouse.cs`） |
| `CheckPeriod`双公司期间校验 | `AuditBefore`/`UnAuditBefore`/`PostBefore`等多处调用 | 活跃，但用同步阻塞方式调用异步方法（见第7章） |

## 5 Controller与DoAction端点表

| 端点 | DoAction名 | 作用 |
|------|-----------|------|
| `GetLocDataSource` | `"GetLocDataSource"` | 获取仓库库存开窗数据（调拨时选源库存） |
| `GetLocationDataSource` | `"GetLocationDataSource"` | 获取仓位库存开窗数据（仓位管理场景下更细粒度选源） |
| `FetchProjectConfigAndSetReadonly` | `"FetchProjectConfigAndSetReadonly"` | 判断当前调拨场景项目号是否必填/只读 |

标准生命周期端点（Add/Update/Delete/Audit/UnAudit/Post/UnPost）由基类`InitController<INV003_TransferDTO>`提供，本Controller只扩展了以上3个专属端点，本身不重复声明标准动作。

## 6 二开指南

**扩展点**：
- 三条业务分支（WINP/FPTP/FMTM）的校验逻辑相互独立，新增第四种调拨类型需要在`HandleTransferOrder`加一个`case`，并补齐对应的`CheckXXXMst`/`HandleXXXItemList`一整套方法，不能指望复用现有三条分支的校验代码。
- `INV003TransferProcessor`是独立于主Business文件的计价处理器，修改计价规则（如新增第三本币支持）应该优先看这个类而不是主文件。

**开发约束（铁律）**：
- 修改`HandleOneStep`/`TwoStepTransferRC`/`TwoStepTransferIS`任何一处的插入逻辑时，必须同时检查另外两个方法是否有相同的问题——三者结构高度相似，是复制粘贴出来的三份，不是共享同一段代码。
- 新增仓库校验规则时要同时更新`CheckWarehouse.Valid`（活的）和评估是否也要同步更新`Valid_new`（死的）——如果确定`Valid_new`永久不会启用，建议清理而不是留着造成误解。
- 涉及`fISBukrs`/`fRCBukrs`不同的跨公司分支代码，修改前必须确认两家公司的本币/第二本币设置是否一致，避免金额精度错位。

## 7 技术风险

- **同步阻塞异步方法**：`new CheckPeriod().CheckPeriodStatus(entity.Mst).GetAwaiter().GetResult()`这一写法在`AuditBefore`（L2123）、`UnAuditBefore`（L2327）、`PostBefore`（L2802）、`UnPostBefore`（附近L3156/L3282）反复出现——在ASP.NET Core的异步请求处理链路里用`.GetAwaiter().GetResult()`同步等待异步方法，高并发场景下有线程池饥饿甚至死锁的风险，是应当逐步替换为`await`的技术债。
- **一步式调拨的插入非原子性**：`HandleOneStep`先插入ISS执行单再插入RCT执行单，中间没有看到显式事务包裹（依赖外层是否有事务），如果ISS插入成功后RCT插入失败，只返回"审核失败"但ISS记录是否回滚未在本方法内明确处理，需要结合外层调用栈确认事务边界。
- **死代码累积**：`INV003_TransferBusiness_old.cs`（整个文件）、`OneStepTransfer`（空方法）、`CheckWarehouse.Valid_new`（未调用方法）三种不同粒度的死代码同时存在于这一个单据模块里，是"死代码不止一种形态"这条方法论教训的集中体现。
- **NOLOCK脏读**：本单据大量查询使用`With(SqlWith.NoLock)`（如`CheckPeriodStatus`内部、`CheckWarehouse.Valid`内部），高并发下存在脏读风险，与其他INV/PUM/SDM单据一致，是系统级的通用选择，不是本单据独有问题。

## 8 跨模块影响点

- **对INV001/INV002/INV019的影响**：调拨执行单据与这三张单据共享`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`物理表，任何针对该表结构做的迁移/加字段操作，都必须同时评估对这四类单据（INV001/002/003/019）的影响，改一处等于改四处的执行落地逻辑。
- **对财务模块的影响**：`INV003TransferProcessor`涉及三币计价与跨公司汇率转换，如果FPTP跨公司调拨确实会触发内部往来记账（需财务模块专册核实），修改计价逻辑会直接影响财务侧的存货计价准确性。
- **对库存交易历史（T_InvD_TrHistMst/Item）的影响**：调拨最终落地的库存台账记录和INV001/002/019、甚至PUM/SDM链的入出库共用同一套交易历史表结构，是全系统库存数据一致性的最终汇合点。

## 附录 实体速查表（`INV003_Transfer`，表`T_InvD_InvTrMst`）

| 字段 | 类型 | 中文注释 | 落库/IsIgnore |
|------|------|----------|---------------|
| fDocMstID | int? | 调拨单ID | 落库（主键） |
| fDocNo | string? | 调拨单号 | 落库 |
| fTrfType | string? | 调拨类型 | 落库，Required |
| fSubTrType | string? | 调拨类型ID | 落库 |
| fAuxTypeName | string? | 调拨类型（显示名） | IsIgnore |
| fTrDocType | string? | 单据类型 | 落库 |
| fTrDocTypeName | string? | 单据类型名称 | IsIgnore |
| fPostingDate | DateTime? | 记账日期 | 落库，Required |
| fIsLocation | bool? | 是否仓位管理 | IsIgnore |
| fISPlantID | int? | 调出工厂ID | 落库 |
| fISPlantCode/fISPlantName | string? | 调出工厂代码/名称 | IsIgnore |
| fISBukrs | int? | 调出公司代码 | 落库 |
| fISLocID | int? | 调出仓库ID | 落库 |
| fISLocCode/fISLocName | string? | 调出仓库代码/名称 | IsIgnore |
| fISIsLocation | bool? | 调出是否仓位管理 | IsIgnore |
| fISDepartID | int? | 调出部门ID | 落库，Required |
| fISDepartCode/fISDepartName | string? | 调出部门代码/名称 | IsIgnore |
| fRCPlantID | int? | 调入工厂ID | 落库 |
| fRCPlantCode/fRCPlantName | string? | 调入工厂代码/名称 | IsIgnore |
| fRCBukrs | int? | 调入公司代码 | 落库 |
| fRCLocID | int? | 调入仓库ID | 落库 |
| fRCLocCode/fRCLocName | string? | 调入仓库代码/名称 | IsIgnore |
| fRCIsLocation | bool? | 调入是否仓位管理 | IsIgnore |
| fRCDepartID | int? | 调入部门ID | 落库 |
| fRCDepartCode/fRCDepartName | string? | 调入部门代码/名称 | IsIgnore |
| fReason | string? | 原因 | 落库 |
| fSourceSys | string? | 来源系统 | 落库 |
| fOthOrd | string? | 其他订单号 | 落库 |
| fOthOrdID | int? | 其他订单ID | 落库 |
| fRemark | string? | 备注 | 落库 |
| fPost | string? | 过账状态 | 落库 |
| fPostCode | int? | 过账状态代码 | 落库 |
| fStatusCode | int? | 状态代码 | 落库 |
| fStatus | string? | 审核状态 | 落库 |
| fPostingYear | string? | 会计年度 | 落库 |
| fPostingPeriod | string? | 会计期间 | 落库 |
