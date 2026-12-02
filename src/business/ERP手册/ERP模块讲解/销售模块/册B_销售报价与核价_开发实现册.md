# 销售报价与核价 · 开发实现册

SDM002_SalesQuote ｜ SDM003_SalesPrice

![销售模块功能菜单](../../ERP模块菜单图片/销售模块.png)

![销售模块业务流程图](../../流程图/销售模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《销售报价与核价 · 业务与设计册》与《全局精髓与模块关联册》（销售链收尾后产出）。

## 1 数据实体与表结构

### 1.1 SDM002_SalesQuote（表：T_SDD_Sales_Quote）

主表无独立Actions子目录，全部逻辑在`SDM002_SalesQuote.Business/SDM002_SalesQuoteBusiness.cs`一个文件里。

| 字段 | 类型 | 落库/IsIgnore | 说明 |
|------|------|---------------|------|
| fSaQuoteID | int | 落库，主键自增 | |
| fSaQuoteNo | string | 落库 | 报价单号 |
| fDate/fEndDate | DateTime | 落库 | 日期/失效日期，转价格库前校验后者 |
| fStatusCode/fStatus | int/string | 落库 | 状态代码/描述 |
| fCustID | int | 落库 | 客户ID |
| fCustCode/fCustName | string | IsIgnore | 客户编号/名称，查询联表填充 |
| fCurrCode/fCurrRate | string/decimal | 落库 | 币别/汇率，`ReCalExchangeRate`保存时重算 |
| fTotalAmt | decimal | 落库 | 总金额，`CalQuoteAmount`汇总明细 |
| fIsTurnPrice | bool | 落库 | 是否已转价格库（单据级） |
| fCommitCode/fCommit/fCommitID/fCommitNa/fCommitDate | 混合 | 落库 | 标准提交流程字段组 |
| fApproverID/fApprover/fAppDate | 混合 | 落库 | 审核人信息 |

### 1.2 T_SDD_Sales_Quote_Item（明细）

| 字段 | 类型 | 落库/IsIgnore | 说明 |
|------|------|---------------|------|
| fQty/fQtyF/fQtyT | decimal | 落库 | 数量/数量段从/到 |
| fBaseQty/fBaseQtyF/fBaseQtyT | decimal | 落库 | 基本单位数量对应值，`SetBaseUnit`换算生成 |
| fPrice/fNetPrice | decimal | 落库 | 含税/不含税单价 |
| fPriceFrmFlag | bool | 落库 | 价格计算标识：0/null不含税算含税，1含税算不含税 |
| fIsTurnPrice | bool | 落库 | 本行是否已转价格库 |
| fRefUID/fRefProdCode | string | 落库 | 关联UID/客户物料编号，唯一性校验维度 |
| fIsNeedSN | bool | **IsIgnore** | 序列号管理标记，仅界面展示 |

### 1.3 SDM003_SalesPrice（表：T_SDD_Sales_Price）

同样无独立Actions子目录和Model文件夹，业务逻辑全在`SDM003_SalesPrice.Business/SDM003_SalesPriceBusiness.cs`，实体定义在`ZURU_ERP.Base.BusinessModel/Sales/SalesPrice/`下。

| 字段 | 类型 | 落库/IsIgnore | 说明 |
|------|------|---------------|------|
| fSaPriceID | int | 落库，主键自增 | |
| fSaPriceNo | string | 落库 | 价格编号——手工新增走正常规则，转价格库生成的是`"TSP"+Unix时间戳`（`SalesCommon.cs` L112），系统里唯一一处不用"模块缩写+三位数字"规则的单号 |
| fSPSrcType/fSPSrcTypeDesc | string | 落库/IsIgnore | 来源类型（10手工/20报价转入）/描述 |
| fEnable | bool | 落库 | **主表**启用标记，注意真正被`GetSalesPrice`查询检查的是明细级同名字段，不是这个 |
| fCommitCode/fCommit | 混合 | 落库 | 提交状态，转价格库时被写成`0`/`"未提交"` |
| fStatusCode/fStatus | int/string | 落库 | 状态代码/描述，转价格库时被直接写成`20`/`"已审核"`，不经过Audit方法 |

主表没有`fTotalAmt`一类的金额汇总字段——进一步印证它是价格主数据表而非交易文档。

### 1.4 T_SDD_Sales_Price_Item（明细，取价匹配的真实字段来源）

| 字段 | 类型 | 落库/IsIgnore | 说明 |
|------|------|---------------|------|
| fBukrs/fCustID/fProdID/fRefUID/fCurrCode/fEndCust | 混合 | 落库 | 八要素匹配维度的六个（另两个是日期区间和数量区间） |
| fBegDate/fEndDate | DateTime | 落库，必填 | 生效/失效日期，新增校验`fBegDate>=当前日期` |
| fQtyF/fQtyT | decimal | 落库 | 数量段 |
| fPrice/fNetPrice | decimal | 落库 | 含税/不含税单价 |
| fEnable | bool | 落库 | **取价匹配唯一检查的状态字段** |
| fSourceNo/fSourceSeq | string/int | 落库 | 来源单号/来源序号，转价格库时回填报价单号及行号 |
| fIsNeedSN | bool | **IsIgnore** | 同SDM002，仅界面展示 |

## 2 生命周期与源码深读

### 2.1 SDM002 Add/Update核心校验链（`SDM002_SalesQuoteBusiness.cs`）

`BeforeAddOrUpdate`（L272-299）依次执行：

```
BeforeAddOrUpdate(entity)
  数量必须>0（否则"数量应该大于0!"）
  CheckfEndDate：fEndDate>=fDate（否则"失效日期不能早于日期!"）
  CheckBeforeAddOrUpdate：同(fProdCode,fRefUID,fUnitCode)分组内数量段不可重叠（HasOverlappingRanges）
  CheckIsAudit：若fSaQuoteID已存在且DB中fStatusCode==20，拒绝修改（"不能修改已审核的报价单!"）
  ReCalExchangeRate：按单据日期重新查汇率，查不到拦截"没有维护...汇率！"
  统一赋值明细公司字段fBukrs
```
【伪代码提炼，逐字源码见L272-299】

`CheckBeforeAddOrUpdate`（L217-265）的唯一性校验原文：

```csharp
var checkPrice = listItem.Any(l => ((l.fPrice ?? 0) <= 0 && (l.fNetPrice ?? 0) <= 0 ) && l.operate != OperateEnum.Delete);
if (checkPrice) { result.msg = $"含税单价或不含税单价必须大于0,请检查!"; ... }
```
（L223-229，逐字源码，含税/不含税单价至少一个>0即可通过，不要求两个都填）

### 2.2 SDM002 UnAudit——本册唯一的后端硬拦截

```csharp
var isAudit = await _businessBase.OperateServices.Db.Queryable<SDM002_SalesQuote>()
    .Where(s => s.fSaQuoteID == model.fSaQuoteID && s.fStatusCode == 20).AnyAsync();
if (isAudit)
{
    result.success = false;
    result.msg = "已审核,不允许反审核,只能禁用!";
    return result;
}
```
（`SDM002_SalesQuoteBusiness.cs` L457-464，逐字源码）业务翻译：报价单一旦审核通过，Business层直接查库确认状态后拒绝反审核请求，不给任何绕过空间——这是真实存在于后端的硬校验，不是前端按钮禁用而已，与采购侧PUM002/PUM003"禁止反审核"只是前端权限位（CommonQuery置0）的实现方式完全不同。

### 2.3 TurnSoPrice——报价转价格库全流程（`SDM002_SalesQuoteBusiness.cs` L667-788）

```
TurnSoPrice(entity)
  查报价单主表，不存在→"报价单不存在!"
  明细为空→"没有可转价格库的数据!"
  fEndDate<当前日期→"失效日期小于当前日期,无法转价格库!"
  取报价单明细dbListItem
  head = quote.Adapt<SDM003_SalesPrice>()           // 主表字段整体映射
  head.fSPSrcType = "20"; head.fSourceNo = quote.fSaQuoteNo
  head.fCommitCode = 0; head.fCommit = "未提交"        // 与fStatusCode矛盾的状态组合
  head.fStatusCode = 20; head.fStatus = "已审核"       // 不经过Audit()，直接赋值
  dbListItem逐行Adapt为T_SDD_Sales_Price_Item：l.fIsTurnPrice=true（原报价明细标记已转）
    item.fBegDate=当前日期, item.fEndDate=quote.fEndDate, item.fEnable=true
    item.fSourceNo=quote.fSaQuoteNo, item.fSourceSeq=l.fSeqNo
  newEntity.fIsTurnOrder = true; newEntity.SystemAutoActionProps = 1  // 系统自动动作标记，绕开提交审批校验
  result = salesCommon.SaveSalesPrice(newEntity)      // 见2.4
  若失败且result.status==501002：仍判定为失败（result.success=false），不静默放行
  回写dbListItem.fIsTurnPrice=true；若该报价单全部明细已转，quote.fIsTurnPrice=true
```
【伪代码提炼，逐字源码见L667-788，L723-748尤其要注意`item.fEnable = true`在Adapt构造阶段就已经写好，这与3.1提到的"转入后未必立即可用"的疑虑不同——转入时构造的DTO本身已经带着fEnable=true】

业务翻译：报价单转价格库这个动作，把"审核"和"提交"两套状态字段拆开处理——状态直接跳到已审核，提交状态却保持未提交——这是产品有意为之的快捷路径：转价格库的数据不需要走完整的提交-审核工作流，但又要在字面上保留"未提交"这个信息以便后续统计报表区分"正式提交审批的价格"和"报价直转的价格"。

### 2.4 SaveSalesPrice——重叠校验与双层Enable/Audit（`SalesCommon.cs` L98-176）

```
SaveSalesPrice(entity)
  CheckSalesPrice基础校验（fBukrs必填等，见2.5）
  entity.Mst.fSaPriceNo = "TSP" + Unix时间戳
  查全表fEnable=true的价格明细allEnableList
  对entity每条明细，按(fBukrs,fCustID,fProdID,fRefUID,fCurrCode,fEndCust)分组比对allEnableList
    若CheckForOverlaps命中且fConfirm≠1 → 拦截，status=501002，"已存在...是否需要更新？"
    若fConfirm==1 → 不拦截，记入duplicateList待禁用
  _businessBase.Add(entity)                      // 落库主表+明细
  若fConfirm==1：把duplicateList中不属于本次新增的记录fEnable置false（禁用旧的冲突记录）
  entity.lstItem1?.Clear()                       // 清空明细引用
  _businessBase.Audit(entity)                    // 框架通用审核方法，非Business自定义
  _businessBase.Enable(entity)                   // 框架通用启用方法，非Business自定义
```
【伪代码提炼，逐字源码见L98-176】

业务翻译：这是报价转价格库、以及未来任何"批量导入价格库"场景共用的核心方法。它自己做了一遍重叠检测（不依赖调用方是否检测过），确保无论从哪个入口写入价格库，数据一致性规则都统一执行一次。`_businessBase.Audit/Enable`调用的是框架基础设施层方法，与`SDM003_SalesPriceBusiness`类里那套按维度重叠检测的自定义`Enable`（2.6）是两条不同代码路径——这里选的是更轻量的框架路径，不会重新触发一次业务层重叠检测（因为明细已被Clear，业务层Enable方法即使被调用也会因为查不到`fRecordID>0`的明细直接返回"请选择启用的明细数据"失败，所以这里必须走框架层）。

### 2.5 SDM003 CheckSalesPrice——新增/修改统一校验（`SDM003_SalesPriceBusiness.cs` L130-314）

```
CheckSalesPrice(entity, tag)
  fBukrs必填
  ReCalExchangeRate：按单据日期重新查汇率
  对每条明细（非删除）：
    含税/不含税单价至少一个>0
    fQtyF/fQtyT不为负、fQtyT不小于fQtyF
    fBegDate/fEndDate必填、fBegDate不大于fEndDate
    fBegDate不早于当前日期（"生效日期不能小于当前时间"，L221-226）
    按物料销售单位换算fBaseUnitQty/fUnitQty、fPricePer
    tag=="Add"时：fEnable重置为false，清空启用人/启用时间       ← 手工新增默认不启用，需另外Enable
  同维度分组做CheckForOverlaps重叠检测，命中即拦截
```
【伪代码提炼，逐字源码见L130-314】

业务翻译：**手工在SDM003界面新增价格记录时，默认是禁用状态**（tag=="Add"分支强制`fEnable=false`），必须再单独执行一次Enable动作才会被订单取价查到；但报价单走`TurnSoPrice→SaveSalesPrice`这条路径时，构造DTO阶段已经把`fEnable`设为`true`（见2.3），且落库后又调用了框架层`Enable`，所以转价格库这条路径的记录是直接可用的——**同一张单据，两条不同的创建入口，默认可用性不一样**，这是本册验证后确认的一个具体细节，此前没有被记录过。

### 2.6 SDM003 Enable/UnEnable——真正的业务层重叠校验（`SDM003_SalesPriceBusiness.cs` L590-717）

```
Enable(entity)
  取entity.lstItem1中fRecordID>0的明细，为空→"请选择启用的明细数据"
  查这些明细当前DB记录currentList，查全表已启用记录allEnableList
  对currentList每条，按维度找allEnableList里的同组记录，加入自身构成待比较集合
    CheckForOverlaps命中：
      fConfirm==1 → 不拦截，记入duplicateList稍后禁用
      否则 → status=502，"已存在...是否需要更新？"，拦截
  批量更新currentList：fEnable=true，写入启用人/启用时间
  fConfirm==1时：duplicateList中排除本次操作对象后，批量禁用（fEnable=false）
```
【伪代码提炼，逐字源码见L590-677】

业务翻译：这是`SDM003_SalesPriceBusiness`类自己实现的、真正会做维度级重叠检测的Enable方法，只有通过**Controller直接调用Enable动作**（对应界面上的"启用"按钮）才会触发；`SaveSalesPrice`走的是2.4提到的框架层Enable，绕开了这套检测——这意味着"转价格库"生成的记录，理论上有可能不经过这层业务校验就直接生效（`SaveSalesPrice`自己在L118-149已经做过一次类似检测，所以实际后果是"检测逻辑在两个不同方法里各写了一份，而不是漏检测"，但这两份实现要同步维护，否则容易出现"这个入口校验了、那个入口没校验"的不一致）。

## 3 转单机制

本组没有严格意义上的"转单过滤器"（TransOrder目录），报价→价格库的转移逻辑内嵌在`TurnSoPrice`方法里（见2.3），核心映射关系：

| 报价单字段 | 价格库字段 | 映射方式 |
|-----------|-----------|----------|
| quote整体 | head | `quote.Adapt<SDM003_SalesPrice>()`（Mapster自动映射同名字段） |
| dbListItem整体 | listItem | `l.Adapt<T_SDD_Sales_Price_Item>()` |
| fSaQuoteNo | fSourceNo | 显式赋值 |
| fSeqNo | fSourceSeq | 显式赋值 |
| fEndDate（单据级失效日期） | fEndDate（每条明细的失效日期） | 显式赋值，同一个失效日期广播给所有转入的明细 |
| （当前时间） | fBegDate | 显式赋值为转单当天，不是报价单的`fDate` |

业务翻译：转价格库时，价格的生效期从"转单当天"开始算，不是从报价单原本的录入日期算——即使报价单是上个月做的，只要今天转价格库，价格从今天才开始生效。

## 4 审核联动全景

| 触发单据 | 动作 | 联动内容 | 启停状态 |
|----------|------|----------|----------|
| SDM002报价单 | Audit | 无（空壳直通） | 无联动 |
| SDM002报价单 | UnAudit | 已审核则硬拦截 | 活跃 |
| SDM002报价单 | TurnSoPrice | 生成SDM003价格库记录，直写fStatusCode=20/fCommitCode=0 | 活跃 |
| SDM003价格库 | Add/Update | CheckSalesPrice全套校验 | 活跃 |
| SDM003价格库 | Audit/UnAudit/Post/UnPost/Close/UnClose | 无（空壳直通） | 无联动 |
| SDM003价格库 | Enable/UnEnable | 明细级重叠检测+启用禁用 | 活跃 |
| SDM004销售订单（下游） | Add/Update | 若`fIsPricing=true`，调用GetSalesPrice取价 | 活跃 |

## 5 Controller与DoAction端点表

| Controller | 端点 | 对应Business方法 | 说明 |
|------------|------|-------------------|------|
| SDM002_SalesQuoteController | `TurnSoPrice`（POST） | `business.DoAction("TurnSoPrice", dto)` | 唯一的自定义业务端点 |
| SDM002_SalesQuoteController | `GetDataSource`（POST） | `business.DoAction("GetDataSource", dto)` | 客户下拉数据源，按信用可用客户过滤 |
| SDM002_SalesQuoteController | Add/Update/Delete/Audit/UnAudit/... | 继承`InitController<T>`基类路由 | 标准CRUD走框架统一路由，不在本Controller里单独声明 |
| SDM003_SalesPriceController | `GetDataSource`（POST） | `business.DoAction("GetDataSource", dto)` | 同上 |
| SDM003_SalesPriceController | Enable/UnEnable/Add/Update/... | 继承`InitController<T>`基类路由 | Enable在此对应2.6的业务层实现 |

## 6 二开指南

**扩展点清单**：
- 价格匹配维度目前固定八个，若要新增维度（如按项目号区分价格），需要同步修改`GetSalesPrice`（查询条件）、`CheckForOverlaps`（重叠检测，两处实现都要改）、`T_SDD_Sales_Price_Item`实体。
- `SaveSalesPrice`目前是报价单转价格库的唯一入口方法，其他单据（如未来的销售合同模块）若要生成价格库记录，应复用这个方法而不是照抄一份新逻辑——本册2.6已指出重复实现是本系统的已知问题，不宜再新增第三份。

**开发约束（铁律）**：
1. 新增价格记录时，若走`SDM003_SalesPriceBusiness.Add`路径，`fEnable`默认是false，必须显式调用Enable才会生效——不要假设新增即可用。
2. 修改`TurnSoPrice`时，注意`entity.lstItem1?.Clear()`（`SalesCommon.cs` L171）后紧跟的`_businessBase.Enable`调用的是框架层，不是本类的`Enable`方法，不要误以为清空明细会导致启用失败。
3. `CheckForOverlaps`存在两份几乎相同的实现（`SDM003_SalesPriceBusiness.cs`与`SalesCommon.cs`），修改重叠判定逻辑必须两处同步改，否则会出现"手工启用被拦截、转价格库却放行"的不一致。

## 7 技术风险

- **重复实现风险**：`CheckForOverlaps`/重叠检测逻辑两处独立维护，修改遗漏会导致业务规则在不同入口表现不一致（见6.3）。
- **单号规则不统一**：`fSaPriceNo`在转价格库路径下用Unix时间戳生成，手工新增走常规规则，两种单号格式共存于同一张表，如果后续有报表/接口按单号格式做解析假设，需要兼容两种格式。
- **无锁并发**：`GetSalesPrice`查询用`SqlWith.NoLock`（脏读），高并发下单场景下，价格记录被禁用的瞬间可能读到即将失效的价格，理论上存在极小概率的价格错配窗口。
- **精度**：`fPricePer`价格单位换算直接取物料基本资料，避免小数（源码注释"避免小数 by sean 20240612"），意味着这是一个曾经踩过精度坑之后加的显式规避，不要在重构时"优化掉"这个看似多余的写法。

## 8 跨模块影响点

- **销售订单SDM004**：本册的价格库是SDM004下单取价的直接依赖（`fIsPricing=true`时强制要求价格库有匹配记录，否则整行拦截无法保存），是销售链里"价格从哪来"这个问题的唯一权威答案，比订单本身手工输入的价格更优先。
- **公司间购销（抛转采购）**：SDM004对`fSaTypCode=="30"`（公司间）且`fIsTransfer=true`的订单，会在价格库取价基础上叠加`T_Sys_Transfer_Account.fProfitRate`利润率加成，这条链路直接对接《采购订单》册记录的"销售抛转采购"活跃机制——价格库不只服务终端客户报价，也是公司间转移定价的基础价。
- **客户物料资料BDM027_ProdCust**：报价单和价格库的Add/Update都会触发`AddNewProdCust`，与采购侧PUM007/PUM002共用同一张`ProdCustMst`表结构（字段完全一致），是销售与采购两侧对"客户/供应商物料对照关系"的共同数据沉淀点。

对应《全局精髓与模块关联册》条目：单据编号≠实际实现位置、判断启用/停用必须穷举全部调用点（销售链收尾后填入具体编号）。

## 附录 实体速查表

**T_SDD_Sales_Quote**（`SDM002_SalesQuote.cs`）：fSaQuoteID(PK)、fBukrs、fSaQuoteNo、fDate、fEndDate、fStatusCode、fStatus、fCustID、fSalerID、fTermsCode、fDepartID、fCurrCode、fCurrRate、fContact、fRefCode、fRemark、fTotalAmt、fIsTurnPrice、fSaTypCode、fAttach、fAttachNumber、fEnable、fCommitCode、fCommit、fCommitID、fCommitNa、fCommitDate、fApproverID、fApprover、fAppDate、fEnableID、fEnableNa、fEnableDate、fPrintCount（IsIgnore：fBukName、fCustCode、fCustName、fSalerName、fTermsName、fDepartCode、fDepartName、fCurrName、fSaTypName、fUnEnable）

**T_SDD_Sales_Quote_Item**：fRecordID(PK)、fBukrs、fSaQuoteID、fSeqNo、fProdID、fProdCode、fRefUID、fProdName、fRefProdCode、fRefProdName、fUnitCode、fBaseQty、fBaseQtyF、fBaseQtyT、fQty、fQtyF、fQtyT、fBaseNetPrice、fBasePrice、fNetPrice、fPricePer、fTaxRate、fTaxCode、fPrice、fNetAmt、fAmt、fTaxAmt、fDisRate、fDisAmt、fCostPrice、fProfitRate、fDeliveryDate、fBaseUnitQty、fUnitQty、fIsTurnPrice、fPriceFrmFlag（IsIgnore：fBukName、fTaxDesc、fIsNeedSN）

**T_SDD_Sales_Price**（`SDM003_SalesPrice.cs`）：fSaPriceID(PK)、fBukrs、fSaPriceNo、fDate、fSourceNo、fSPSrcType、fCustID、fSalerID、fDepartID、fSaTypCode、fAttach、fAttachNumber、fPrintCount、fRemark、fEnable、fCommitCode、fCommit、fStatusCode、fStatus、fCommitID、fCommitNa、fCommitDate、fApproverID、fApprover、fAppDate、fEnableID、fEnableNa、fEnableDate（IsIgnore：fBukName、fSPSrcTypeDesc、fCustCode、fCustName、fUserCode、fUserName、fDepartCode、fDepartName、fSaTypName）

**T_SDD_Sales_Price_Item**：fRecordID(PK)、fBukrs、fSaPriceID、fSeqNo、fCustID、fSalerID、fCurrCode、fCurrRate、fProdID、fRefUID、fProdCode、fProdName、fUnitCode、fRefProdCode、fRefProdName、fBaseQtyF、fBaseQtyT、fQtyF、fQtyT、fNetPrice、fPrice、fPricePer、fTaxRate、fTaxCode、fDisRate、fBegDate、fEndDate、fCostPrice、fProfitRate、fSourceNo、fSourceSeq、fEndCust、fBaseUnitQty、fUnitQty、fEnable、fEnableID、fEnableNa、fEnableDate、fPriceFrmFlag（IsIgnore：fTaxDesc、fIsNeedSN）
