# 盘点与盈亏 · 开发实现册

INV006_InvPlan ｜ INV004_InvSurplus ｜ INV005_InvDeficit

![库存模块功能菜单](../../ERP模块菜单图片/库存模块.png)

![库存模块业务流程图](../../流程图/库存模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《盘点与盈亏 · 业务与设计册》与《全局精髓与模块关联册》（库存链收尾后产出）。

## 1 数据实体与表结构

### 1.1 实体类命名混乱说明（先讲清楚，避免后面表格看不懂）

本组三张单据背后的实体类命名比此前任何一组都混乱，梳理如下，本册后续一律以"实际被Business文件真正查询/写入"的那一份为准：

| 类名 | 命名空间 | 映射表 | 谁在用、怎么用 |
|------|----------|--------|----------------|
| `InvPlan`/`InvPlanItem` | `INV006_InvPlan` | `T_InvD_InvPlanMst`/`T_InvD_InvPlanItem` | 盘点计划自己的落库实体，唯一权威 |
| `InvSurplusMst`/`InvSurplusItem` | `INV004_InvSurplus.Model` | `T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv` | INV004正常Add/Audit/Post的落库实体 |
| `INV005_InvDeficit`（主表）+`T_InvD_DocItem_Inv`（明细，直接用共享类名） | `INV005_InvDeficit.Model` | `T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv` | INV005正常Add/Audit/Post的落库实体 |
| `Com_InvSurplusMst`/`Com_InvSurplusItem`/`Com_InvDeficit`/`Com_T_InvD_DocItem_Inv` | `ZURU_ERP.Base.BusinessModel.Stock.InvPlan` | 同上两张表 | **独立声明的第二套类**，专门作`AutoPost`方法的参数类型（`Com_InvSurplusDTO`/`Com_InvDeficitDTO`），让"手工新增单据审核后自动过账"这条路径用统一的DTO形状处理，不代表另一张表 |
| `InvSurplusMst`/`InvSurplusItem`（INV006本地复制）+`INV005_InvDeficit`（INV006本地复制）+`InvSurMst`/`InvSurItem`（INV006又一套本地复制） | `INV006_InvPlan.Model` | 同上两张表 | INV006生成盘盈盘亏（用`InvSurplusMst`/`Item`+`INV005_InvDeficit`）和反审核删除（用`InvSurMst`/`InvSurItem`）分别用了两套不同命名的本地副本，**同一张表在同一个项目文件夹里被两组不同名字的类各自独立声明**，是"表结构跨项目重复声明"架构惯例的加强版 |

**结论**：无论走哪个类名，最终落的物理表只有两张——`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`。这两张表现在已确认被以下单据共享（累计事实，跨越采购/销售/库存三条链）：INV001其他入库(`RCT-OTH`)/INV002其他出库(`ISS-OTH`)/INV019报废出库(`ISS-SCR`)/INV004盘盈(`RCT-ST`)/INV005盘亏(`ISS-ST`)，加上INV003调拨执行文档另外新增的`ISS-TR`/`RCT-TR`/`ISS-TRIN`/`RCT-TRIN`，这一张表目前已知承载至少9种`fTrType`、覆盖6类库存单据。

### 1.2 盘点计划INV006字段全景

**主表 `T_InvD_InvPlanMst`（部分关键字段，落库字段与IsIgnore字段已区分）**

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fInvPlanNo | 盘点方案号 | 落库，必填 |
| fInvPlanName | 盘点方案名称 | 落库 |
| fFrzDate | 库存数冻结日期 | 落库，必填 |
| fPostingDate | 记账日期 | 落库 |
| fBukrs | 公司代码 | IsIgnore，运行时反查工厂表带出 |
| fPlantID/fPlantCode/fPlantName | 工厂ID/编号/名称 | fPlantID落库必填，Code/Name为IsIgnore |
| fLocID/fLocCode/fLocName | 仓库ID/编号/名称 | fLocID落库必填（支持逗号分隔多仓库），Code/Name为IsIgnore |
| fIsAutoPost | 是否自动过账 | 落库 |

**明细表 `T_InvD_InvPlanItem`（部分关键字段）**

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fProdID/fProdRefID | 物料ID/物料定制ID | 落库 |
| fFrzQty | 冻结数量（账面基准） | 落库 |
| fActQty | 实盘数量（基本单位） | 落库，仓管录入 |
| fScrActQty/fScrUnitCode | 实盘数量（录入单位）/录入单位 | 落库，支持非基本单位录入再折算 |
| fDiffQty | 盘点差异 | 落库，=fActQty-fFrzQty |
| fBatchNo/fSerialNo | 批次号/序列号 | 落库 |

### 1.3 盘盈单INV004/盘亏单INV005共享字段全景（表`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`）

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fDocNo | 单据号 | 落库，系统自动生成场景=盘点方案号`fInvPlanNo` |
| fTrType | 事务类型 | 落库，盘盈`RCT-ST`/盘亏`ISS-ST` |
| fCntSourceType | 来源类型 | 落库，系统自动生成为盘点计划的`fCntSourceType`透传，人工新增为`BYHAND` |
| fStatusCode/fStatus | 状态码/状态文本 | 系统自动生成场景直接写20/"已审核"（见2.3） |
| fCommitCode/fCommit | 提交码/提交文本 | 系统自动生成场景直接写0/"未提交"（见2.3） |
| fPostCode/fPost | 过账码/过账文本 | 落库，Post前0/"未过账" |
| fOthOrd/fOthOrdItem | 来源盘点方案号/明细行号 | 落库，回指`InvPlan`/`InvPlanItem` |
| fInvAmt/fInvTrAmt/fInvSndAmt | 本币/原币/第二本币金额 | 计算，来自`StockCommon.CalcAmt`按加权平均成本算出 |
| fIsUpdAmt/fIsUpdQty | 是否更新金额/数量 | 计算，按物料类型`fMTypeCode`带出 |
| fTrQtq/fTrScrQtq | 事务数量/事务数量（第二单位） | 计算，盘盈=`fDiffQty`原值，盘亏=`-fDiffQty`取正 |

## 2 生命周期与源码深读

### 2.1 盘点计划审核：批量生成盘盈盘亏（`INV006_InvPlanBusiness.cs` Audit，L240-400）

```
Audit(entity)
  差异明细 = entity.lstItem1.Where(fDiffQty != 0)
  差异明细为空 → fAutoClose=true（无需生成盘盈盘亏，直接结案）
  否则：
    调用 GenInvSurplusOrDeficit(差异明细, entity.Mst, out invSurplus, out invDeficit)
    invSurplus有值 且 fIsAutoPost=true → 校验序列号CheckSN(invSurplus)
    invDeficit有值 → 校验序列号CheckSN(invDeficit) → 校验库存充足性CheckStockQty(invDeficit)
  非自动结案分支：
    开启数据库事务
    Audit_ChangeStatus(...)：盘点计划本身走_businessBase.Audit + 落库生成盘盈盘亏主表/明细
    提交事务
    按生成的fDocID/fTrType（RCT-ST/ISS-ST）调用StockCommon.UpdateStock做库存过账
    过账失败 → 手工把盘盈盘亏单的fPostCode/fPost/fPostID等字段重置回"未过账"（不是数据库事务回滚，是应用层补偿）
  fIsAutoPost=true 或 fAutoClose：
    开启第二个事务
    fAutoClose时才真的调用_businessBase.Audit(entity)让盘点计划进入审核状态
    Audit_After(...)做审核后置处理
    提交/回滚事务
  返回result
```
【伪代码提炼，逐字源码见L240-400】

**业务翻译**：这个方法把"审核盘点计划"这一个用户动作，拆成了两层事务——第一层管"生成盘盈盘亏单据本身"，第二层管"库存过账"，两层之间用应用层的字段重置做补偿而不是数据库事务回滚。这意味着如果过账那一步失败，盘盈盘亏单据本身已经真实落库（第一层事务已提交），只是被改回"未过账"状态，不会消失。

### 2.2 生成盘盈单/盘亏单明细：加权平均成本计价（`GenInvSurplusOrDeficit`，L910-1230附近）

核心判断逻辑逐字保留：

```csharp
// L1002-1032（盘盈主表赋值片段）
InvSurplusMst entityMst = new InvSurplusMst();
entityMst.fDocNo = model.fInvPlanNo;
entityMst.fTrType = "RCT-ST";
...
entityMst.fStatusCode = 20;
entityMst.fStatus = "已审核";
...
/*2025.01.10 与Frank.Yang 沟通,不走审批流直接审核的单据,提交状态为未提交*/
entityMst.fCommitCode = 0;
entityMst.fCommit = "未提交";
```

盘亏主表（L1153-1182）同构，仅`fTrType="ISS-ST"`、`fFunCode="INV05"`（盘盈是`"INV04"`）。

明细行的金额来源（L1100-1119）：

```csharp
List<CalAmtEntity> listResult = await _common.CalcAmt(listockCost);
// 按 fProdID+fProdRefID+fBatchNo+fSerialNo+fSalesOrderNoInv+fSalesSeqNoInv+fRefCode 匹配
pair.A.fInvAmt = pair.B.fAmt1;
pair.A.fInvTrAmt = pair.B.fAmt;
pair.A.fInvSndAmt = pair.B.fAmt2;
pair.A.fProdPrice = pair.B.fProdPrice;
```

**业务翻译**：盘盈盘亏的入账/出账金额不是人工填的，是调用共享的`StockCommon.CalcAmt`方法按当前库存的加权平均成本反查出来的。这个方法名字里的"Amt"（金额）而不是"Price"（单价），说明它一次性把三币金额都算好了，业务代码只管取值不管怎么算。

### 2.3 盘亏库存充足性校验（`CheckStockQty`，L651-712，11维度分组）

```csharp
// L654-682：按11个维度GroupBy汇总本次盘亏数量
data.lstItem1.GroupBy(x => new {
    x.fPlantID, x.fLocID, x.fLocationID, x.fProdID, x.fProdRefID,
    x.fBatchNo, x.fSerialNo, x.fSalesOrderNoInv, x.fSalesSeqNoInv,
    x.fRefCode, x.fInvType
})
...
fQty = -p.Sum(s => s.fTrQtq.ObjToDecimal()),
fAllowMinus = false
```
错误消息原文（L698-704）：
```
"工厂:{msg[0].fPlantCode},仓库:{msg[0].fLocCode},仓位:{msg[0].fLocationCode}," +
"物料:{msg[0].fProdCode},UID:{msg[0].fRefUID},批次号:{msg[0].fBatchNo},序列号:{msg[0].fSerialNo},库存数量为" + ... + ",数量不足,请检查！"
```

**业务翻译**：`fAllowMinus=false`是关键——明确禁止本次校验把库存扣成负数，只要11个维度里任意一组当前库存不够冲减这次盘亏数量，整单立即拦截，不会出现"扣着扣着扣成负库存"的情况。

### 2.4 反审核：物理删除盘盈盘亏单，库存事务历史删除被注释（`UnAudit`，L719-762）

```csharp
// L730-746
var idsToDelete = Db.Queryable<InvSurMst>().Where(x => x.fDocNo == entity.Mst.fInvPlanNo).Select(x => x.fDocMstID).ToList();
Db.Deleteable<InvSurItem>().Where(x => idsToDelete.Contains(x.fDocMstID)).ExecuteCommandHasChangeAsync();
Db.Deleteable<InvSurMst>().Where(x => idsToDelete.Contains(x.fDocMstID)).ExecuteCommandHasChangeAsync();
//删除库存事务主表与库存事务明细表  2025.11.25 暂时注释
//string sql = $"DELETE FROM T_InvD_TrHistItem WHERE fDocMstID IN ({...})";
//await Db.Ado.ExecuteCommandAsync(sql);
//sql = $"DELETE FROM T_InvD_TrHistMst WHERE fDocMstID IN ({...})";
//await Db.Ado.ExecuteCommandAsync(sql);
```

**业务翻译**：这是本册最重要的风险点（详见第7章）——盘盈盘亏单主表明细表被真实物理删除，但如果这些单据已经过账生成了库存交易历史（`T_InvD_TrHistMst`/`T_InvD_TrHistItem`），对应历史记录不会被清理，成为找不到源单据的孤儿数据。

### 2.5 手工新增单据的自动过账路径（`INV004_InvSurplusBusiness.AutoPost`，L100-198）

```
Audit(entity)
  entity走_businessBase.Audit
  fIsAutoPost=true → 把entity.Adapt成Com_InvSurplusDTO → 调用AutoPost(entity2)

AutoPost(entity)
  校验序列号CheckSN
  Post(model)
  非BYHAND来源 → 查同fDocNo下所有RCT-ST/ISS-ST非BYHAND单据是否全部过账
    全部过账 → 更新InvSurplusPlan（盘点方案）fCloseCode=40已结案
             → 按fInvTable动态拼SQL清零T_Inv_Location*/T_Inv_Warehouse*的fFrzQty/fFrzDate
             → 清零T_Pub_Warehouse.fIsNotIn/fIsNotOut
  StockCommon.UpdateStock落库存事务
```
【伪代码提炼，逐字源码见L76-198】

**业务翻译**：这条路径是"手工新增盘盈单，审核时勾选自动过账"的场景，逻辑上和INV006批量生成后自动过账（2.1）几乎是同一套业务规则的两份独立实现——两处都在做"查全部是否过账→改盘点方案结案→解冻仓库"，是一次没有被抽成公共方法的逻辑重复（见第7章技术风险）。

## 3 转单机制

本组没有独立的`TransOrder`过滤器文件——盘点计划到盘盈/盘亏单不是"下推转单"模式（不是仓管手工点"转单"按钮选源单据），是`GenInvSurplusOrDeficit`方法在`Audit`内部**同步直接构造**目标实体并赋值，字段映射关系直接体现在赋值语句里（如`entityItem.fOthOrd = model.fInvPlanNo`回填来源单号），没有独立的SQL过滤器可摘录。唯一可以类比"转单条件"的，是`Audit`方法开头对`fDiffQty!=0`的过滤——这就是"哪些盘点明细行会转成盘盈盘亏单"的判定条件，等价于其他单据组的转单SQL。

## 4 审核联动全景

| 触发单据 | 动作 | 联动内容 | 启停状态 |
|----------|------|----------|----------|
| INV006审核 | Audit | 按差异正负生成盘盈单/盘亏单（状态直写20已审核） | 活跃 |
| INV006审核（fIsAutoPost=true） | Audit内嵌 | 序列号校验+盘亏库存充足性校验+过账+盘点方案结案判定+仓库解冻 | 活跃 |
| INV004/005手工新增单据审核（fIsAutoPost=true） | Audit→AutoPost | 与上一行几乎相同的一套联动，独立实现 | 活跃（重复实现，见技术风险） |
| INV006反审核 | UnAudit | 物理删除盘盈盘亏单主表明细表 | 活跃 |
| INV006反审核 | UnAudit（库存事务历史删除） | **已停用**（2025-11-25整段注释） | 停用 |

## 5 Controller与DoAction端点表

三个Controller（`INV006_InvPlanController`/`INV004_InvSurplusController`/`INV005_InvDeficitController`）都是极薄的空壳类，只在构造函数里注入`IBusiness<XXXDTO>`，**没有声明任何自定义`[HttpPost]`端点**——所有前端调用统一走基类`InitController`提供的通用路由，按`action`参数字符串反射进`business.DoAction(actionName, entity)`。DoAction可路由到的动作即第2章列出的Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Import/Export/Post/UnPost/Close/UnClose/CommonQuery（INV006还多一个`OwnerClose`）。

## 6 二开指南

- **扩展点**：`GenInvSurplusOrDeficit`是唯一决定"盘点差异如何变成盘盈盘亏单"的地方，改计价规则（比如想改成标准成本而非加权平均成本）只需要改`StockCommon.CalcAmt`的调用方式，不需要动三张单据各自的Business文件。
- **开发约束（铁律）**：
  1. 任何新增的库存事务类单据，如果要复用`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`，必须先确认新的`fTrType`取值不与现有9种冲突。
  2. 不要在`INV004_InvSurplusBusiness.AutoPost`和`INV006_InvPlanBusiness.Audit`之外再实现第三份"查全部过账→改结案→解冻仓库"的逻辑，如果要改这条规则，两处都要同步改。
  3. 反审核前必须先判断单据是否已过账（`fPostCode!=0`），已过账的不应该走物理删除这条路径（见7.1），否则会产生孤儿库存交易历史。

## 7 技术风险

### 7.1 反审核物理删除+库存历史删除被注释（详见2.4，最高优先级风险）

已过账的盘盈盘亏单被反审核时，主表明细表被物理删除，但`T_InvD_TrHistMst`/`T_InvD_TrHistItem`不会同步清理，产生找不到源单据的孤儿库存交易历史，且这条删除代码是2025-11-25之后才被注释掉的（此前应该是完整的），**极可能是一处尚未修复的回归缺陷**，需要向对应开发者确认是否是有意为之。

### 7.2 逻辑重复：AutoPost与INV006.Audit两处独立实现同一套"结案判定+仓库解冻"

见2.5，两处代码几乎逐行相同，任何一处改了业务规则而忘了改另一处，会造成"手工新增单据走的规则"和"系统自动生成单据走的规则"悄悄分叉。

### 7.3 应用层补偿代替数据库事务回滚（2.1）

Audit方法里，"生成盘盈盘亏单"和"库存过账"分属两个先后提交的数据库事务，过账失败时靠手工把状态字段改回"未过账"来补偿，不是标准的事务回滚。如果在"提交第一个事务"和"手工补偿"之间进程崩溃，会留下已生成但状态字段处于中间态的盘盈盘亏单。

### 7.4 精度与NOLOCK

延续本系统一贯的三币精度处理与`SqlWith.NoLock`查询习惯，本组的库存查询（如`CheckStockQty`里的分组汇总）同样使用NOLOCK，理论上存在脏读窗口，与已在其他单据组记录过的同类风险一致。

## 8 跨模块影响点

- **对采购/销售链的间接影响**：盘盈盘亏共用的`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`表，同一张表已经被其他入库/出库/报废（INV001/002/019）和调拨（INV003执行文档）共用，任何针对这张表结构的变更（加字段、改索引）都会同时影响这五六类单据，改动前必须评估全部`fTrType`分支。
- **对成本模块（FCM）的影响**：盘盈盘亏按加权平均成本入账/出账，会直接改变该物料后续的加权平均成本基数，月末成本核算取到的单位成本会包含盘点调整的影响，不是一个孤立的库存数量事件。
- **对仓库主数据的影响**：盘点期间仓库级`fIsNotIn`/`fIsNotOut`硬冻结，会阻断该仓库下所有其他单据（采购入库、销售出库、调拨等）的正常收发，跨模块排期时必须把盘点窗口纳入考虑。

对应《全局精髓与模块关联册》条目：物理表按业务语义复用、直接写死状态跳过Audit()、回写必须可逆（采购链收尾后填入具体编号）。

## 附录 实体速查表

### T_InvD_InvPlanMst（盘点计划主表，节选）

| 字段 | 类型 | 中文注释 |
|------|------|----------|
| fInvPlanNo | string | 盘点方案号 |
| fInvPlanName | string | 盘点方案名称 |
| fFrzDate | DateTime | 库存数冻结日期 |
| fPostingDate | DateTime | 记账日期 |
| fPlantID | int | 工厂ID |
| fLocID | string | 仓库ID（支持逗号分隔） |
| fIsAutoPost | bool | 是否自动过账 |

### T_InvD_InvPlanItem（盘点计划明细，节选）

| 字段 | 类型 | 中文注释 |
|------|------|----------|
| fProdID | int | 物料ID |
| fProdRefID | int | 物料定制ID |
| fFrzQty | decimal | 冻结数量 |
| fActQty | decimal | 实盘数量（基本单位） |
| fScrActQty | decimal | 实盘数量（录入单位） |
| fDiffQty | decimal | 盘点差异（基本单位） |
| fBatchNo | string | 批次号 |
| fSerialNo | string | 序列号 |

### T_InvD_DocMst_Inv / T_InvD_DocItem_Inv（盘盈盘亏共用，节选，其余字段与其他入库/出库/报废/调拨执行文档一致）

| 字段 | 类型 | 中文注释 |
|------|------|----------|
| fTrType | string | 事务类型（本组：RCT-ST盘盈/ISS-ST盘亏） |
| fCntSourceType | string | 来源类型（系统生成/BYHAND手工） |
| fOthOrd | string | 来源单号（回指盘点方案号） |
| fOthOrdItem | int | 来源明细行号 |
| fInvAmt | decimal | 本币金额 |
| fInvTrAmt | decimal | 原币金额 |
| fInvSndAmt | decimal | 第二本币金额 |
| fIsUpdAmt | bool | 是否更新金额 |
| fIsUpdQty | bool | 是否更新数量 |
