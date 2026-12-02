# 标准成本报价与工作台 · 开发实现册

FCM001_StdCostQuote ｜ FCM002_StdCostWorkbench

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《标准成本报价与工作台 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 FCM001主表 `T_Co_StdCost_Quote`（`FCM001_StdCostQuote.cs`）

| 字段 | 类型 | 落库/IsIgnore |
|------|------|----------------|
| fStdQuoteID | int，主键自增 | 落库 |
| fStdQuoteCode | string | 落库 |
| fBukName | string | **IsIgnore**（公司全称，查询时联表带出） |
| fCurrName | string | **IsIgnore** |
| fUnitName | string | **IsIgnore** |
| fCost_USD/fCost_RMB | decimal | 落库，`MockCost`写回 |
| fStatusCode/fStatus、fCommitCode/fCommit | int/string | 落库，标准状态字段对 |
| fIsImpoort | bool | 落库，标记来源是否为导入 |

### 1.2 FCM001明细 `T_CO_StdCost_Quote_Item`

主表以外的成本构成字段：`fMatCost`/`fMatFixedCost`/`fMatVarCost`/`fMatVarQty`（材料，固定/可变两套单价）、`fTransportCost`/`fTransportQty`（运输）、`fLaborCost`/`fLaborQty`（人工，落库但不参与汇总，见册A2.2）、`fMachineCost`/`fMachineQty`（机台，同样不参与汇总）、`fOthCost`/`fOthQty`（其他，同样不参与汇总）、`fFixedOrVar`（F/V标记）。

### 1.3 FCM002：无持久化主表

`FCM002_StdCostWorkbench.cs`（L10-11）：
```csharp
[SugarTable("", "ZURU_ERP")]
public class FCM002_StdCostWorkbench: OperateEntity
```
表名为空字符串——与PUM019对账查询工具、AAM009内存直改端点同类，本模块不落库任何"工作台记录"，所有状态靠`t_CSTM_StdCostRunMoniter`（运算监控表，存储过程内维护，C#侧只读写`fEng_Status`等少数字段）承载。

## 2 生命周期与源码深读

### 2.1 FCM001.MockCost——模拟成本汇总（`Business.cs`L108-146）

```
MockCost(listItem)
  取本币币种(firsCurrencyCode) ← CurrencyCommon().GetLocalCurrency
  各行若fCurrCode为空 → 补本币
  按fCurrCode去重取汇率字典 ← GetRateResultDic
  逐行:
    fCurrRate = 汇率
    fMatAmt = (fMatCost??0)×(fQty??0) + (fTransportCost??0)×(fQty??0)   【L137-138，逐字】
    fMatAmt_RMB/USD = fMatAmt × 对应汇率
    costResult.fCost_RMB += fMatCost_RMB
    costResult.fCost_USD += fMatCost_USD                                  【L142-143，逐字——只累加材料，不含fLaborCost/fMachineCost/fOthCost】
  返回 costResult
```
业务翻译：主表"模拟成本"字段的真实口径是"Σ(材料单价×数量) + Σ(运输单价×数量)"，人工/机台/其他单价即使录入了明细行也不会被计入这个总额。

### 2.2 FCM001.ImportChildList——Excel导入（`Business.cs`L168-398）

关键判断逻辑逐字摘录：

```csharp
// L294-296，固定/可变过滤
.Where(o => o.fFixedOrVar?.Trim().ToLower() == "f" || o.fFixedOrVar?.Trim().ToLower() == "v" || string.IsNullOrEmpty(o.fFixedOrVar?.Trim()))
```

```csharp
// L298-336，主表不存在则新建（编号规则与系统惯例不同）
mst = new FCM001_StdCostQuote
{
    fStdQuoteCode = "ACC" + DateTime.Now.ToString("yyyy-MM-dd") + randomSerialNumber,
    fStdQuoteName = "房建-墙",   // 硬编码默认值，见3.1
    ...
};
```

【伪代码提炼，逐字源码见L349-383】
```
若fCProdCode在T_Pub_Prod_Base里找不到匹配:
  自动Insert一条T_Pub_Prod_Base
    fMTypeCode="FJ", fKindID=4, fStatusCode=20, fStatus="已审核"
    fRemark="标准成本模拟自动导入"
```
业务翻译：导入路径对"物料不存在"的处理不是拦截报错，是自动补建一条已审核状态的物料主数据，且备注固定为这句话，可以据此在物料主数据里筛出全部自动补建的记录。

### 2.3 FCM001.SyncAWS——跨库同步（`Business.cs`L818-876）**含SQL注入风险**

```csharp
// L847-856，字符串插值拼接DELETE语句，对方数据库连接
var dNum = await awsDB.Ado.ExecuteCommandAsync($@"
        delete from [dbo].[T_CO_StdCost_Quote_Item] where fStdQuoteID in (
            select fStdQuoteID from [dbo].[T_CO_StdCost_Quote] 
                where fProdCode = '{dbModel.fProdCode}' 
                and fBukrs = '{dbModel.fBukrs}' 
            )");
var hNum = await awsDB.Ado.ExecuteCommandAsync($@"  
         delete from [dbo].[T_CO_StdCost_Quote] 
            where fProdCode = '{dbModel.fProdCode}' 
            and fBukrs = '{dbModel.fBukrs}' ");
```
业务翻译：审核状态的报价单同步到另一个SQL Server实例（连接字符串取自配置`AwsConnectionStrings:DefaultConnection`）时，先按`fProdCode`+`fBukrs`删对方库里的旧记录再插入新数据。`fProdCode`理论上来自受控的物料主数据，但只要这条链路上任何一处允许用户自由输入物料编码文本，就构成注入风险，是本组新发现的SQL拼接实例（累计已在质量/计划/财务模块多次出现的同一系统性问题）。

### 2.4 FCM002.CalculateDataAsync——三段式运算主流程（`FCM002_StdCostWorkbenchBusiness.cs`L127-264）

【伪代码提炼，逐字源码见L127-264，关键判断保留原文】
```
CalculateDataAsync(param)
  若param.fPlantID<=0 → 拦截"工厂不能为空"
  若param.fSPeriod为空 → 取当前年月，fConfirm=1，tag=1
  ValidRunMoniterAsync(param) → 若同期别3小时内有计算中记录 → 拦截500500
  更新t_CSTM_StdCostRunMoniter.fEng_Status='S'（正在计算）
  若param.fConfirm未设置且tag==0:
    demandCount = GetDemandCountAsync(param)  // 查t_CSTM_StdCostProd本期已读数量
    若demandCount>0 → 返回202"是否需要重新读取数据"弹窗，不继续算
    否则 fConfirm=1
  若fConfirm==1:
    GenerateEngineDataAsync(重取升版) → 若失败返回500502
  StdCostCalculate(param) → 计算并保存
  finally: 若失败 → ModifyRunMoniter置fEng_Status='C'
```
`GetDemandCountAsync`（L271-275）与`ModifyRunMoniter`（L283-287）的SQL都是内嵌命名参数（`@fPlantID`），非字符串插值，是参数化写法的正面对照。

### 2.5 FCM002_StdCostCommon.StdCostCalculate——引擎调用与知识边界（`FCM002_StdCostCommon.cs`L78-160）

```csharp
// L127，逐字——唯一的“真计算”调用点，方法体在StdCost_Core类库内，本册不展开
apiResult.success = stdCostCalculator.CalcStdCost(_APSArgs, out apsErr);
```
喂给引擎的9张`DataTable`（L94-111，逐字字段序）：`dtRmCostItem`（材料成本）、`dtManuCostItem`（加工成本）、`dtMngCostItem`（经营成本）、`dtProdMst`（物料）、`dtProdUnit`（单位转换）、`dtBOMMst`/`dtBOMItem`（BOM主/细表）、`dtUnitMst`（单位主数据）、`dtCheckDataLog`（检测结果）——全部来自`SP_CSTD_GetStdCostData`一次查出的`DataSet`（`ReadData`L196-225），**存储过程内部的取数逻辑与`StdCost_Core.Calculator.CalcStdCost`内部的分摊算法均在C#代码范围外，是本册的明确知识边界，留给未来的成本引擎专册核实**。

### 2.6 SaveData——结果落库（`FCM002_StdCostCommon.cs`L312-526）**含两处SQL拼接**

```csharp
// L472-484，string.Format拼SQL统计已写入笔数（fPlantID/fSPeriod均来自受控参数，风险较低但仍是同一拼接惯例）
sql.Append("where a.fPlantID={0} and a.fSPeriod='{1}' ");
...
iCount_RST = await sqlSugarClient.Ado.GetIntAsync(string.Format(sql.ToString(), param.fPlantID, param.fSPeriod));
```
```csharp
// FCM002_StdCostCommon.cs L615-618，_SaveMRPCalcLog——sMsg为自由文本日志内容，字符串插值拼exec语句，风险高于上一处
string sql = "exec SP_MRPD_SaveMRPCalcLog @fMRPVerNo='{0}',@fStTime='{1}',@fContents=N'{2}',@UserCode='{3}',@UserName='{4}'";
sql = string.Format(sql, _fSPeriod ?? "", StTime, sMsg, App.User.fUserCode, App.User.fUserName);
dbNew.Ado.ExecuteCommand(sql);
```
业务翻译：保存阶段先动态建三张`tmp*`临时表（表名内嵌6位用户ID片段+GUID片段+时间戳防冲突，L321-325）、`BulkCopyAsync`批量写入，再调`SP_CSTD_SaveStdCostResult`把临时表数据原子性地转存到正式表，`finally`块无条件删除临时表（L513-521）。`_SaveMRPCalcLog`的方法名带"MRP"字样但被标准成本模块复用，是计算日志记录的公共基础设施，不是MRP专属。

## 3 转单机制

本组两个模块都不参与标准的转单（TransOrder）体系：

- FCM001报价单不生成下游单据，`SyncAWS`是跨数据库同步而非本系统内的转单。
- FCM002工作台不消费上游单据，输入完全来自存储过程按工厂+期别聚合的配置数据（材料价/加工费/管理费快照，来源于第二组"标准成本要素配置"将展开的FCM003-008，本册指出边界，不重复展开）。

## 4 审核联动全景

| 单据 | Audit联动 | 启停状态 |
|------|-----------|----------|
| FCM001 | 无——`Audit`方法体只有注释占位，直通`_businessBase.Audit`（L515-521） | 无联动 |
| FCM002 | 无独立Audit概念，运算成功与否体现在`t_CSTM_StdCostRunMoniter.fEng_Status` | 不适用 |

## 5 Controller与DoAction端点表

### 5.1 FCM001（`FCM001_StdCostQuoteController.cs`）

| 端点 | 对应DoAction/方法 | 业务含义 |
|------|---------------------|----------|
| CalExchangeRate | DoAction("CalExchangeRate") | 按明细币种重新查汇率并回填fCurrRate |
| GetBomItemProdList | DoAction("GetBomItemProdList") | 按BOM编号查询子件清单（联表`T_Pub_CustBom_Item`），同物料多行数量自动合并求和 |
| BuildTree/BuildChildList | DoAction("BuildTree"/"BuildChildList") | 只读BOM树浏览 |
| SyncAWS | DoAction("SyncAWS") | 已审核报价单同步到AWS别名数据库（见2.3风险） |
| ImportChildList | DoAction("ImportChildList") | Excel导入明细，缺物料自动补建主数据 |

### 5.2 FCM002（`FCM002_StdCostWorkbenchController.cs`对应DoAction）

| DoAction | 方法 | 业务含义 |
|----------|------|----------|
| StdCost_InitLoad | StandCostInitLoad | 初始化加载（内部转调GenerateEngineData） |
| GenerateEngineData | GenerateEngineData | 数据预检（不落正式结果） |
| StdCost_CalculateData | CalculateDataAsync | 完整三段式运算（4.1） |

## 6 二开指南

**扩展点**：
- FCM001的`fLaborCost`/`fMachineCost`/`fOthCost`字段若要真正参与"模拟成本"总额，需要修改`MockCost`（L108-146）的累加逻辑，当前实现是明确的功能缺口而非设计选择（字段命名和用途高度暗示本应参与汇总）。
- FCM002的引擎替换/升级需要在`StdCost_Core`类库范围内进行，工作台层只负责编排，不要在`FCM002_StdCostCommon.cs`里直接改算法。

**开发约束（铁律）**：
- 禁止在`SyncAWS`一类跨库同步代码里继续用字符串插值拼接过滤条件，新增同类功能必须使用`SugarParameter`参数化查询。
- 新增运算类功能如需要监控表，应复用`t_CSTM_StdCostRunMoniter`同款"工厂+期别+fEng_Status"设计，不要每个模块各自发明一套监控表结构。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| SQL拼接（DELETE语句） | `Business.cs`L847-856（`SyncAWS`） | 对方库操作，`fProdCode`/`fBukrs`字符串插值，累计SQL拼接系统性问题的又一实例 |
| SQL拼接（日志写入） | `FCM002_StdCostCommon.cs`L615-618（`_SaveMRPCalcLog`） | `sMsg`为自由文本，风险高于纯数值拼接场景 |
| SQL拼接（统计查询） | `FCM002_StdCostCommon.cs`L472-484 | `string.Format`拼SQL，参数来自受控字段，风险较低但仍是同一惯例 |
| 跨库连接凭据集中配置 | `Business.cs`L824-830，`AwsConnectionStrings:DefaultConnection` | 连接字符串管理需要与主库同等的保密级别 |
| 引擎调用缺乏超时保护 | `FCM002_StdCostCommon.cs`L127 | `CalcStdCost`是同步阻塞调用，大批量工厂+期别运算时长未见显式超时/取消机制，只能靠人工3小时窗口经验判断 |

## 8 跨模块影响点

- FCM002运算结果（`t_CSTM_StdCostMst`/`Item`）是全链路暂估/结转的价格来源之一，具体被哪些下游模块读取，留给成本模块后续分组核实。
- FCM001自动补建的物料主数据（`T_Pub_Prod_Base`）会直接进入全系统的物料池，采购/生产/库存链的所有单据都可能选到这些"标准成本模拟自动导入"的物料，需要与主数据治理流程衔接。
- `_SaveMRPCalcLog`方法名跨用MRP/标准成本两个模块，二开时搜索"MRP"相关代码可能会误命中标准成本模块的日志调用。

对应《全局精髓与模块关联册》条目：知识边界范式、SQL拼接系统性风险范式（成本模块收尾后填入具体编号）。

## 附录 实体速查表

**T_Co_StdCost_Quote**：fStdQuoteID(PK)/fBukrs/fStdQuoteCode/fStdQuoteName/fBomCode/fStatusCode/fStatus/fProdID/fProdCode/fProdName/fProdName_En/fUnitCode/fDate/fCurrCode/fCurrRate/fCost/fCost_USD/fCost_RMB/fCommitCode/fCommit/fEnable/fIsImpoort/fCreatorID/fCreator/fCDate/fCommitID/fCommitNa/fCommitDate/fApproverID/fApprover/fAppDate/fEnableID/fEnableNa/fEnableDate/fModifierID/fModifier/fModiDate（IsIgnore：fBukName/fUnitName/fCurrName）

**T_CO_StdCost_Quote_Item**（部分，聚焦成本构成字段）：fRecordID(PK)/fStdQuoteID/fSeqNo/fCProdID/fCProdCode/fCProdName/fCProdDesc/fVersion/fMatAmt/fMatCostExpr/fMatCost/fMatFixedCost/fMatVarCost/fMatVarQty/fMatVarUnit/fTransportCost/fTransportUnit/fTransportQty/fBrandCode/fXProdCode/fLaborCost/fLaborQty/fMachineCost/fMachineQty/fOthCost/fOthQty/fBrandName/fMaterial/fFinish/fHeatTreatment/fRouteVersion/fQty/fUnitCode

**FCM002_StdCostWorkbench**：`[SugarTable("","ZURU_ERP")]`不落库，字段仅作前端表单占位。
