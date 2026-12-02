# 完工入库与报废 · 开发实现册

PPM011_WOGoodsReceipt ｜ PPM006_WOScrap

![生产模块功能菜单](../../ERP模块菜单图片/生产模块.png)

![生产模块业务流程图](../../流程图/生产模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《完工入库与报废 · 业务与设计册》与《全局精髓与模块关联册》。

> 生产模块v4.0重写序列第五组，生产链目前进度5/6。

## 1 数据实体与表结构

### 1.1 PPM011_WOGoodsReceipt（主表）

来源：`ZURU_ERP.Base.BusinessModel/PPM/WOGoodsReceipt/PPM011_WOGoodsReceipt.cs`，与倒冲发料共用同一张物理表`T_InvD_DocMst_PP`/`T_InvD_DocItem_PP`（`fTrType`区分方向）。

| 字段 | 含义 | 落库/IsIgnore |
|------|------|----------------|
| fDocMstID | 主键 | 落库 |
| fTrType | 事务类型：RCT-WO/RCT-SUBW/RCT-WOB/RCT-WOC/ISS-WOI/ISS-SUB | 落库 |
| fPlantID | 工厂 | 落库 |
| fPickingRules | 拣货规则 | 落库 |
| fPostingDate/fPostingPeriod/fPostingYear | 记账日期/期间/年度 | 落库，期间与年度由`PeriodDateCheck`回填 |

### 1.2 PPM011_WOGoodsReceiptItem（明细，落库表`T_InvD_DocItem_PP`）

| 字段 | 含义 | 落库/IsIgnore |
|------|------|----------------|
| fDocItemNo | 行号 | 落库，Add时按顺序重排 |
| fWOrderID/fWOrderSeqNo | 关联工单/行号 | 落库 |
| fWIssueItemID | 关联领料单明细 | 落库 |
| fTrScrQtq/fTrQtq | 入库数量（生产单位/基本单位） | 落库 |
| fBackFlushQty/fBaseBackFlushQty | 倒冲数量 | 落库 |
| fIsBackFlush | 是否倒冲行 | 落库 |
| fProdPrice/fPricePer | 单价/价格分母 | 落库，CheckAop计算 |
| fInvAmt/fInvTrAmt/fInvSndAmt | 金额（本币/交易币/第二本币） | 落库，CheckAop计算 |
| fBatchNo/fSerialNo | 批次号/序列号 | 落库，Post阶段生成/校验 |
| fUnStockQty | 未入库数量 | IsIgnore，CommonQuery动态计算还原 |

### 1.3 PPM011_WOGoodsReceiptFlush（倒冲请求/展示模型）

来源：`Model/PPM011BackFlushRequest.cs`及实体`PPM011_WOGoodsReceiptFlush.cs`。承载`GetBackFlushList`/`Picking`计算出的应倒冲行（物料/仓位/批次/序列号/应倒冲数量），是"计算结果"而非独立持久化主体——最终落库仍是`PPM011_WOGoodsReceiptItem`（`fIsBackFlush=true`的那些行）。

### 1.4 PPM006_WOScrap/PPM006_WOScrap_Item

来源：`Model/PPM006_WOScrap.cs`/`PPM006_WOScrap_Item.cs`（本地Model文件夹即落库实体）。

| 字段 | 含义 | 落库/IsIgnore |
|------|------|----------------|
| fWScrapID | 主键 | 落库 |
| fWIssueID/fWIssueSeqNo | 关联领料单/行号 | 落库，报废必须挂靠具体领料记录 |
| fCProdID | 报废物料 | 落库 |
| fQty/fBaseQty | 报废数量 | 落库 |
| fPatchQty/fBasePatchQty | 补料数量 | 落库 |
| fIsWIPReduce | 是否冲减在制品 | 落库 |
| fRemainScrapQty/fRemainPatchQty | 剩余可报废/可补料数量 | IsIgnore，CommonQuery动态还原 |

**关联的PPM013领料单明细字段（本组会读写，完整定义见《工单领料与消耗》册附录）**：`fSelScrapQty`/`fBaseSelScrapQty`（已选报废数量，PPM006 Add/Update/Delete维护）、`fScrapQty`/`fBaseScrapQty`/`fPatchQty`/`fBasePatchQty`（正式报废/补料数量，PPM006 Audit/UnAudit维护）、`fWipQty`/`fBaseWipQty`（在制品数量，`fIsWIPReduce=true`时联动）、`fMustQty`/`fQty`（应领/已领数量，倒冲计算的分母来源）。

## 2 生命周期与源码深读

### 2.1 PPM011 Add——完工入库与倒冲发料一次生成

`PPM011_WOGoodsReceiptBusiness.cs` L88-145：

```
【伪代码提炼，逐字源码见L88-145】
Add(entity)
  会计期间校验（fFinTypeCode="MM"）失败 → 直接返回
  明细行号重排（fDocItemNo顺序生成）
  _businessBase.Add(entity) 失败 → 返回
  若 fTrType 属于 ISS-SUB/ISS-WOI（本身就是倒冲发料子单）→ 直接返回，不再递归生成倒冲
  否则：
    若携带倒冲明细(lstItem3非空) → GenerateWOGoodsReceipt生成倒冲发料子单
    AddWIfQty：回写领料单明细已领数量
    AddWOSelStockQty：回写工单已入库选定数量
```

`[CusAction(nameof(CheckAop))]`挂在Add/Update上——真实生效（见2.3），不是孤儿。

### 2.2 PPM011 Audit/UnAudit——先审倒冲子单再审主单

`PPM011_WOGoodsReceiptBusiness.cs` L268-303（Audit）/L311-335（UnAudit）：

```
【伪代码提炼，逐字源码见L268-335】
Audit(entity)
  期间校验 → AutoQCOrderCheck质检单校验
  查找关联倒冲子单（fOthOrdID==本单fDocMstID 且 fTrType in (ISS-SUB,ISS-WOI)）
  若存在 → 先Audit倒冲子单
  再Audit主单
  若系统参数 InvDocAutoPostAfterApprove=true → ModuleLoader.LoadBusinessModule("PPM011_WOGoodsReceipt","Post",...) 自动过账

UnAudit(entity)：镜像顺序，先UnAudit倒冲子单，再UnAudit主单
```

`ModuleLoader.LoadBusinessModule`是本仓库里"审核后自动过账"的标准手法（与PPM052→PPM005、PPM049→PPM003机制一致），**不是**"直接写死状态跳过Audit()"那类硬编码手法——这里是走真实的Post()调用链，区别要分清。

### 2.3 CheckAop——真实生效的定价与事务类型计算（第三例"CheckAop"命名，但这次不是孤儿）

`Actions/CheckAop.cs` L28-218，挂载于Add/Update的`[CusAction(nameof(CheckAop))]`（`PPM011_WOGoodsReceiptBusiness.cs` L87/L153），确认真实生效。核心计算（L165-197）：

```csharp
item.fTrType = item.fSourceType == wi && item.fWOrderTypeID == (int)WOrderType.Dismantling ? "RCT-WOB"
             : item.fSourceType == wi && item.fWOrderTypeID != (int)WOrderType.Dismantling ? "RCT-WOC"
             : model.fTrType;
item.fInvType = "G";
item.fIsBackFlush = false;
item.fProdPrice = common.GetSVProdPrice(stockCostPrices, pubProdFinal, item);
...
item.fInvAmt = GetfTrScrQtq(item) * item.fProdPrice / item.fPricePer;
```

`GetSVProdPrice`按**当前库存成本价**（`StockCostPriceQueryModel.Stock`）取价，不是汇总领料成本+人工+制费实时算出的完工成本——业务翻译：完工入库当下用的是"库存现有均价"这个近似值，真正准的完工成本要等月末FCM成本模块重新核算。

### 2.4 Post——批次生成、库存事务落地、工序状态回写

`PPM011_WOGoodsReceiptBusiness.cs` L468-588：

```
【伪代码提炼，逐字源码见L468-588】
Post(entity)
  期间校验
  若 fTrType in (RCT-WO, RCT-SUBW)：
    先Post关联的倒冲发料子单
    批次号生成（按物料+关联UID+生产日期+到期日期分组，调存储过程Sp_Sys_GetLiuShui，前缀取配置Inv_Batch_Prefix，未配置则拦截）
    回写工单fStockQty/fBaseStockQty
  _businessBase.Post(entity) 主单过账
  回写领料单明细 fBackFlushQty/fStockQty/fConsumeQty/fWipQty 等字段
  UpdateRouteStatus：更新工单工序状态
  StockCommon.UpdateStock：生成正式库存事务（T_InvD_TrHistMst/Item）
```

### 2.5 Delete——含倒冲主表/明细的级联清理，无孤儿风险

`PPM011_WOGoodsReceiptBusiness.cs` L218-260：

```csharp
// 已生成质检单拦截
string? isAutoQCOrder = await configCommon.GetSysConfigByConfCode("PPAutoQCOrder");
var woQcNoCount = woGoodsReceiptItem.Where(x => !string.IsNullOrEmpty(x.fWoQcNo)).Count();
if (isAutoQCOrder == "1" && woQcNoCount > 0)
{
    result.msg = "已生成质检单，不允许删除，请检查！";
    return result;
}
...
// 删除倒冲主表
await Db.Deleteable<T_InvD_DocMst_PP>()
    .Where(p => SqlFunc.Subqueryable<T_InvD_DocItem_PP>()
        .Where(s => s.fOthOrdID == entity.Mst.fDocMstID)
        .Where(s => s.fDocMstID == p.fDocMstID && p.fTrType == "ISS-SUB").Any())
    .ExecuteCommandAsync();
// 删除倒冲细表
var trTypes = new List<string> { "ISS-WOI", "ISS-SUB" };
await Db.Deleteable<T_InvD_DocItem_PP>()
    .Where(s => s.fOthOrdID == entity.Mst.fDocMstID && s.fIsBackFlush == true && trTypes.Contains(s.fTrType))
    .ExecuteCommandAsync();
```

与INV006盘点计划`UnAudit`遗漏删除交易历史（见事实库库存链条目）形成对比——本单据的Delete把主表/明细/交易历史三处都级联删干净，是"回写必须可逆"原则的正面案例。

### 2.6 应倒冲数量的计算核心——GetBackFlushList

`PPM011_WOGoodsReceiptBusiness.cs` L1300-1507（含两条SQL分支，L1309/L1336），核心比例分摊逻辑在L1478-1493：

```csharp
if (data?.fTrScrQtq < workOrder?.fQty - workOrder?.fSelStockQty)
{
    var numA = (wissueItem?.fMustQty * (item.fTrScrQtq ?? 1) / (workOrder?.fQty ?? 1)).ObjToDecimal();
    var numB = (wissueItem?.fMustQty - wissueItem?.fQty).ObjToDecimal();
    if (item.fIsNeedSN == true) { numA = Math.Floor(numA); } // 序列号管理物料向下取整
    decimal fMustBackFlushQty = Math.Min(numA, numB);
    item.fMustBackFlushQty = Math.Round(fMustBackFlushQty.ObjToDecimal(), qtyPrecisionBase, MidpointRounding.AwayFromZero);
}
else
{
    item.fMustBackFlushQty = Math.Round((wissueItem?.fMustQty - wissueItem?.fQty).ObjToDecimal(), qtyPrecisionBase, MidpointRounding.AwayFromZero);
}
```

业务翻译：`numA`是"这次完工数量按BOM比例应耗的量"，`numB`是"这条领料记录还剩多少没领"，取较小值——保证既不超BOM配比、也不超领料单余额。`wissueItem.fMustQty`来自`T_PPD_Work_Issue_Item`（PPM013领料单明细），是工单创建时按BOM展开锁定的应领量，本方法**不会**重新查询物料当前生效BOM。SQL查询条件（L1330）`((wo.fWOrderTypeID NOT IN(3,4) AND B.fIsBackFlush =1) OR wo.fWOrderTypeID =3)`——工单类型3（`WOrderType`枚举，推测为拆卸类工单）无条件参与倒冲计算，其余类型要求领料单行显式标记`fIsBackFlush=1`才参与。

### 2.7 Picking——倒冲的库存分配执行

`PPM011_WOGoodsReceiptBusiness.cs` L891-1099，逐行按`fPickingRules`从`GetInvQtyList`返回的库存明细里分配数量（L994-1039），过期批次拦截（L1003-1008）：

```csharp
if (item.fIsChkValid == true && pickingItemNext.fExpDate != null && pickingItemNext.fExpDate < dto.fPostingDate)
{
    result.msg = locator["WOGoodsReceipt_CheckPostingDate", [...]];
    result.success = false;
    return result;
}
```

库存不足时（`lstInvQty`为空）直接把该行倒冲数量置0、清空批次/序列号（L984-991），**不拦截整单**——业务翻译：允许"完工先入库、倒冲数量后补"，缺料不阻断完工流程。

### 2.8 PPM006报废单——纯统计冲抵，Post/UnPost未实现

`PPM006_WOScrapBusiness.cs` L357-373：

```csharp
public async Task<ApiResult> Post(PPM006_WOScrapDTO entity)
{
    // 在这里添加你的代码...
    return await _businessBase.Post(entity);
}
public async Task<ApiResult> UnPost(PPM006_WOScrapDTO entity)
{
    // 在这里添加你的代码...
    return await _businessBase.UnPost(entity);
}
```

两个方法体是框架生成的空壳注释，**没有被开发者补充任何业务逻辑**——不属于本轮已知的三种死代码形态（不是被注释、不是`_old.cs`、不是特性被注释），是**第四种情形：从未被实现的空白样板**，直通基类意味着这两个动作即使被调用也不产生任何实际效果（基类默认实现通常只是改状态字段，不涉及库存）。

真正有业务逻辑的是Audit/UnAudit联动的`CalcQty`（L214-267）：

```csharp
issueItem.fScrapQty = issueItem.fScrapQty + oper * item.fQty;
issueItem.fPatchQty = issueItem.fPatchQty + oper * item.fPatchQty;
if (issueItem.fScrapQty < issueItem.fPatchQty)
{
    errMsg.AppendLine(...["PPM006_PatchQtyOverthanScrapQty", [workIssue?.fWIssueNo, issueItem.fSeqNo.ToString()]]);
    continue;
}
...
if (item.fIsWIPReduce == true)
{
    issueItem.fWipQty = issueItem.fWipQty - oper * item.fQty;
    issueItem.fBaseWipQty = issueItem.fBaseWipQty - oper * item.fBaseQty;
}
```

`oper`参数（Audit传1，UnAudit传-1）让同一段计算逻辑服务正反两个方向，是可逆回写的一个简洁实现范式。

## 3 转单机制

本组两张单据都不是靠标准"转单过滤器"（TransOrder目录）生成的：

- PPM011的"倒冲子单"由Add内部方法`GenerateWOGoodsReceipt`直接构造，不经过菜单选单流程；
- PPM006的报废记录直接挂靠领料单明细，没有上下游转单关系；PPM006本身也不生成下游单据。

真正的"转单"发生在PPM011与领料单（PPM013）、工单（PPM001/PPM001Multi）之间的双向字段回写：完工入库回写领料单`fBackFlushQty`/`fStockQty`/`fConsumeQty`/`fWipQty`，回写工单`fStockQty`/`fBaseStockQty`；反过账时对称冲减。

## 4 审核联动全景

| 联动 | 触发点 | 启停状态 |
|------|--------|----------|
| 联动审核倒冲子单 | PPM011 Audit/UnAudit | 活跃 |
| 系统参数自动过账/自动反审核 | PPM011 Audit/UnPost，`InvDocAutoPostAfterApprove` | 活跃，走真实Post()/UnAudit()调用（ModuleLoader），不是硬编码状态 |
| 审核自动质检单校验 | PPM011 Audit（`AutoQCOrderCheck`） | 活跃 |
| 报废/补料数量联动领料单 | PPM006 Audit/UnAudit（`CalcQty`） | 活跃 |
| 在制品数量冲减 | PPM006 Audit/UnAudit，`fIsWIPReduce=true`时 | 活跃 |
| PPM006 Post/UnPost | 无 | **未实现空壳**，调用不产生额外效果 |

## 5 Controller与DoAction端点表

| 端点/DoAction | 所属 | 业务含义 |
|---------------|------|----------|
| Add/Update/Delete/Audit/UnAudit/Post/UnPost | PPM011_WOGoodsReceiptController | 完工入库标准生命周期 |
| DoAction("Picking") | PPM011_WOGoodsReceiptController | 倒冲库存分配（拣货） |
| DoAction("GetBackFlushList") | 同上 | 计算应倒冲物料清单 |
| DoAction("CalAmount"/"CalTrScrQtq") | 同上 | 数量/金额换算（单位转换+精度） |
| DoAction("CalBackFlushQty") | 同上 | 服务端重算应倒冲数量（防重复倒冲） |
| DoAction("GenerateOrderQc") | 同上 | 生成质检单 |
| DoAction("GetDataSourceWorkOrder"/"ByBatch"/"BySerial"/"ByWorkOrder"/"BySubWorkOrder") | 同上 | 各类下拉数据源查询 |
| Add/Update/Delete/Audit/UnAudit | PPM006_WOScrapController | 报废单标准生命周期（Post/UnPost为空壳） |

## 6 二开指南

- **扩展点**：`GetSVProdPrice`是完工入库计价的唯一入口，二开如需接入更精确的实时成本（如按工单实际归集成本），应在此处或其上游`stockCostPrices`查询处扩展，不要在CheckAop外新增一套计价逻辑造成两处口径。
- **开发约束（铁律）**：新增完工入库分支时，必须同时考虑`GenerateWOGoodsReceipt`（倒冲子单生成）与Delete/UnPost的级联清理是否同步覆盖，避免出现INV006那样的"生成容易、清理遗漏"的孤儿数据。
- **PPM006 Post/UnPost是空白样板**：如果未来业务需要报废单直接产生库存事务（比如报废品需要转报废库位），必须在这两个方法里补充实现，不能假设基类会自动处理库存。

## 7 技术风险

- **完工入库计价用当前库存均价，非最终成本**：任何依赖`fProdPrice`/`fInvAmt`做实时报表的功能，必须明确标注"暂估值，以FCM月末核算为准"，避免管理层把入库当天的单价当成真实毛利依据。
- **倒冲缺料静默降级**：库存不足时`Picking`把倒冲数量记0而不报错，长期跟踪缺失时容易被忽略，建议配合内控建立"倒冲数量持续为0"的异常报表。
- **PPM006 Post/UnPost空壳**：若后续版本被误以为"已实现"直接开放给用户操作，实际什么都不会发生，容易造成用户困惑，建议前端隐藏这两个按钮或在文档中显式声明未启用。

## 8 跨模块影响点

- 与《生产工单》册呼应：完工入库消耗的BOM用量口径继承自工单创建时锁定的PPM013领料单，不受BOM改版影响，验证了工单册"BOM版本锁定"结论的下游落地。
- 与《工单领料与消耗》册呼应：本组回写的`fBackFlushQty`/`fConsumeQty`/`fWipQty`等字段，正是上一组讲的"已领数量三字段三路径"体系里的关键组成部分，二开涉及领料相关统计时要同时核对两册。
- 与库存链呼应：`StockCommon.UpdateStock`生成的库存事务，最终落在与PUM/INV/SDM各链条相同的交易历史表体系里，遵循"物理表按业务语义复用"范式（本组新增RCT-WO/RCT-SUBW/RCT-WOB/RCT-WOC/ISS-WOI/ISS-SUB六个`fTrType`取值）。
- 对应《全局精髓与模块关联册》条目：物理表按业务语义复用、"直接写死状态vs真实ModuleLoader自动过账"的手法区分（采购链收尾后填入具体编号）。

## 附录 实体速查表

**PPM011_WOGoodsReceipt（主表）**：fDocMstID、fTrType、fPlantID、fPickingRules、fPostingDate、fPostingPeriod、fPostingYear、fBukrs。

**PPM011_WOGoodsReceiptItem（明细）**：fDocItemID、fDocMstID、fDocItemNo、fWOrderID、fWOrderSeqNo、fWIssueItemID、fOthOrdID（关联倒冲子单）、fCProdID/fProdID、fTrScrQtq、fTrQtq、fBackFlushQty、fBaseBackFlushQty、fMustBackFlushQty、fIsBackFlush、fProdPrice、fPricePer、fInvAmt、fInvTrAmt、fInvSndAmt、fCurrCode、fSndCurrCode、fBatchNo、fSerialNo、fPrddate、fExpDate、fWoQcNo（质检单号）、fUnStockQty（IsIgnore）。

**PPM006_WOScrap（主表）**：fWScrapID、fBukrs、fPostingDate。

**PPM006_WOScrap_Item（明细）**：fWScrapItemID、fWScrapID、fWIssueID、fWIssueSeqNo、fCProdID、fQty、fBaseQty、fPatchQty、fBasePatchQty、fUnitCode、fUnitQty、fBaseUnitQty、fIsWIPReduce、fRemainScrapQty（IsIgnore）、fRemainPatchQty（IsIgnore）。

**关联的PPM013_WorkIssue_Detail字段（本组读写，权威定义见《工单领料与消耗》册）**：fMustQty、fQty、fSelScrapQty、fBaseSelScrapQty、fScrapQty、fBaseScrapQty、fPatchQty、fBasePatchQty、fWipQty、fBaseWipQty、fBackFlushQty、fBaseBackFlushQty、fStockQty、fBaseStockQty、fConsumeQty、fBaseConsumeQty。
