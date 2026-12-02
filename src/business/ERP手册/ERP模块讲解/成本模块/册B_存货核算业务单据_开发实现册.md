# 存货核算业务单据 · 开发实现册

FCM015_Fexpense/FexpenseGroup ｜ FCM022_HSAdjust ｜ FCM023_HSPurShareExpense ｜ FCM024_HSPurHook ｜ FCM026_InStkCostHS ｜ FCM027_EstimateCostHS ｜ FCM028_WWInStkHS ｜ FCM030_OthStkHS

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《存货核算业务单据 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 FCM022_HSAdjust（存货核算调整单）

主表`HSAdjust`（`FCM022_HSAdjust.Model`）核心字段：`fHSAdjID`主键、`fHSAdjNO`单据号、`fBukrs`公司、`fAcctSystemID`核算体系、`fAcctPolicyID`会计政策、`fAdjOrdKind`单据类型、`fAdjType`业务类型、`fDate`业务日期、`fCurrCode`/`fSndCurrCode`本币/第二本币、`fHSCalcID`归属核算主表ID（Add阶段回填，非用户输入）。

明细`HSAdjust_Item`：`fHSAdjItmID`、`fPlantID`工厂、`fProdID`物料、`fLocID`仓库、`fLocationID`仓位（`fIsLocation`为true时必填）、`fRefUID`（`fIsCustBom`可配置物料时必填）、`fTrCurrCode`原币、`fAdjAmt`/`fAdjTrAmt`/`fAdjSndAmt`调整金额三币、`fHSRangeID`/`fHSRangeItmID`核算范围（Add阶段回填）。

明细2`HSAdjust_Exp`（费用明细）：`fExpID`费用项目外键（必填）、`fHSAdjItmID`外键关联Item、`fSeqNo`序号（`HandleExpSeqAsync`按`fHSAdjItmID`分组自动累加）、`fAmt`/`fTrAmt`/`fSndAmt`费用金额三币。

### 1.2 FCM023_HSPurShareExpense（采购费用分摊）

无独立持久化主表——`AssignmentRequest`（`FCM023_HSPurShareExpense.Model\AssignmentRequest.cs`）是纯内存请求对象，携带`AP`（`List<HSPurShareExpenseItem>`，应付单侧待分配金额）与`InvDoc`（`List<HSPurShareExpenseStock>`，库存单侧权重与分配结果）两个集合。`HSPurShareExpenseItem`关键字段：`fAPOrderNo`应付单号、`fDocNo`（若有值则CASE 8定向分配）、`fFinalAmt`/`fFinalTrAmt`/`fFinalSndAmt`待分配金额三币。`HSPurShareExpenseStock`关键字段：`fWeight`权重、`fFinalTrAmt`（AmountWeightValidationStrategy用它和`fWeight`比对）、`fCurrAmt`/`fCurrFinalTrAmt`/`fCurrSndAmt`分摊结果三币。

`AssignmentResult`（输出）：`APItem`（分摊后的应付单副本）+`AssignedStocks`（分摊后的库存单列表）。

### 1.3 FCM024_HSPurHook（采购钩稽日志）——纯日志表，无自定义字段扩展

`FCM024_HSPurHookBusiness.cs`（187行全文）除`[CusAction(nameof(DeleteAop))]`的`Delete`外，其余12个生命周期方法全部是`_businessBase`的直通调用，`CommonQuery`也是零加工的直通查询（`FCM024_HSPurHookBusiness.cs`L183-186）。类头注释直接写"采购钩稽日志"（L14）。实体`HSPurHook`/`HSPurHookItem`/`HSPurHookItemExp`结构上是`FCM023`分摊结果的落库形态（分摊单号+分摊明细+分摊费用行），本组代码范围内未找到`HSPurHook`的Add调用点，`HookLogService.GenerateAndSaveHookLogsAsync`（`AssignmentHandle.cs`L62-63调用）大概率是真正的落库入口，但`HookLogService`类本身不在本次读取范围内，留白标注。

### 1.4 FCM026/027/028/030（四张入库核算单据）——命名对称但主表各自独立

| 单据 | 主表 | 来源 |
|------|------|------|
| FCM026_InStkCostHS | `InStkCostHsMst`/`InStkCostHS` | 采购入库 |
| FCM027_EstimateCostHS | `FCM027_EstimateCostHS`/`_Item`/`_Exp` | 暂估入库 |
| FCM028_WWInStkHS | `WWInStkHSMst`/`WWInStkHS` | 委外入库 |
| FCM030_OthStkHS | `InStkCostHsMst`（与FCM026同名实体类，**表结构跨项目重复声明又一例**）/`OthStkHS` | 其他入库 |

四张单据DTO均带`lstItem2`（费用明细，元素类型`ExpenseItem`，FCM026/028/030各自独立声明了一份同名`ExpenseItem`类，字段结构一致，属"表结构跨项目重复声明"惯例的又一批实例，不逐一展开）。

## 2 生命周期与源码深读

### 2.1 FCM026_InStkCostHSBusiness——典型的"薄壳Business"

全部标准生命周期方法（`FCM026_InStkCostHSBusiness.cs`L34-178）逐一直通`_businessBase`，`Add`方法上的挂载特性被注释（L33`//[CusAction(nameof(AddAop))]`），即没有自定义前后置校验。真正的业务方法是`CommonQuery`（L185-297）、`SaveHSStkIndex`（L305-359）、`GetPrice`（L366-370）、`CheckExpenseTabDisplay`（L378-382），四者全部委托给`new HSCommon()`（`ZURU_ERP.Base.BusinessCommon.FCM.HS`命名空间）执行。

`CommonQuery`的加工逻辑（L189-296）：查完基础列表后，从查询结果的`fAcctSystemID`/`fAcctPolicyID`/`fBukrs`取第一行确定核算体系上下文，查`T_Fi_SysPara`表`fFinTypeCode='FP'`+`fKey='IsFPEnable'`判断"是否启用实际成本(FP)"（**这一步是字符串插值拼SQL**，见第7章），再按每行的`fStkSeqID`批量查`HSCommon.BatchGetExpenseItems`把费用明细挂到每行的`lstItem2`上返回给前端。

【伪代码提炼，逐字源码见L185-296】
```
CommonQuery(dto)
  result = 基类通用查询(dto)
  若结果为空 → 直接返回
  取第一行的核算体系/组织/公司上下文
  查T_Fi_SysPara判断fIsFPEnable
  收集所有行的fStkSeqID
  若有fStkSeqID → HSCommon.BatchGetExpenseItems批量查费用明细，逐行挂到lstItem2
  否则 → 逐行lstItem2置空列表
  返回加工后的result
```

### 2.2 FCM023分摊算法——权重比例分配+末项吃尾差（逐字源码）

`AssignmentHandle.ExecuteDirectAssignment`（`AssignmentHandle.cs`L113-187）：

```csharp
// L146-180，原文摘录（略去日志语句）
for (int i = 0; i < hSPurShareExpenses.Count; i++)
{
    var stock = hSPurShareExpenses[i];
    var weight = stock.fWeight ?? 0m;
    if (i < hSPurShareExpenses.Count - 1)
    {
        var allocatedAmount = Math.Round(assignedAmount * weight / totalWeight, 2);
        var allocatedTrAmount = Math.Round(assignedTrAmount * weight / totalWeight, 2);
        var allocatedSndAmount = Math.Round(assignedSndAmount * weight / totalWeight, 2);
        // ...累加totalAssigned/totalAssignedTrAmt/totalAssignedSndAmt
    }
    else
    {
        var remainingAmount = assignedAmount - totalAssigned;
        var remainingTrAmount = assignedTrAmount - totalAssignedTrAmt;
        var remainingSndAmount = assignedSndAmount - totalAssignedSndAmt;
        // 最后一项直接吃尾差，不再按比例算
    }
}
```

`ExecuteAssignment`（L74-108）的CASE 8/9分支：应付单`fDocNo`非空时，只把`request.InvDoc`里`fDocNo`匹配且`fWeight>0`的库存单纳入分配范围（定向分配）；`fDocNo`为空时，理论上应该把`fWeight>0`的库存单纳入（L94行`matchedStock`变量算出来但**没有被使用**，L95直接传入`request.InvDoc`全集而不是过滤后的`matchedStock`——**这是一处代码疑点**：CASE 9的过滤条件被计算出来却没有实际生效，等价于"不管权重是否大于0，全部候选库存单都参与分摊"，与注释描述的"按权重分配"不完全一致，已在第7章标注为技术风险）。

### 2.3 HSPriceHelper——九种批量取价策略（`ZURU_ERP.Base.BusinessCommon.FCM.HS.HSPriceHelper.cs`）

| 方法 | 行号 | 策略 |
|------|------|------|
| BatchGetLatestPurchaseOrderPrices | L25 | 最新采购订单价 |
| BatchGetLatestPurchasePrices | L86 | 最新采购价（核价单口径，呼应采购链PUM003） |
| BatchGetInitialWeightedAvgPrices | L147 | 期初加权平均价 |
| BatchGetLatestInPrices | L197 | 最新入库价 |
| BatchGetLatestOutPrices | L231 | 最新出库价 |
| BatchGetEstimatePrices | L265 | 暂估价（呼应采购链PUM005/PUM021暂估应付） |
| BatchGetMarketPrices | L316 | 市场价 |
| BatchGetProdPlanPrices | L414 | 生产计划价（呼应成本链FCM001/002标准成本） |
| BatchGetTransferOutPrices | L447 | 调拨转出价（呼应库存链INV003调拨） |
| BatchGetHSCalcPrices | L496 | 核算结果价（引用上一期/当期核算主表结果） |

**知识边界**：这九个方法各自内部的具体取数SQL/加权平均公式实现，本次未逐一展开读取（`HSPriceHelper.cs`单文件篇幅较大），只确认了方法签名与用途分工，具体算法留给后续如需深入时单独核实，不编造公式细节。哪一种策略在什么条件下被选中调用（即"加权平均价什么时候用、最新采购价什么时候用"的路由逻辑），本组代码范围内未找到集中的路由方法，推测由上一组`FCM012_HSValuationMethod`的估值方法配置驱动，具体路由代码留白。

## 3 转单机制

本组单据均不是标准的"上下游转单"关系（没有`TransOrder\`目录下的过滤器类），是通过共享服务类（`HSCommon`）横向调用，不是纵向单据转单。唯一的"来源"关系是FCM026/027/028/030各自对应PUM005/暂估/PPM011委外/INV001其他入库四条业务来源，但转换逻辑（如果存在）在对应来源单据自己的Business文件里触发（如PUM005 Post时是否调用FCM026生成核算记录，本组代码范围内未找到反向调用证据，留白，不越权断言）。

## 4 审核联动全景

| 单据 | 审核联动 | 启停状态 |
|------|----------|----------|
| FCM022调整单 | 无发现下游联动代码（凭证生成等） | 未展开，留白 |
| FCM023分摊 | 生成FCM024钩稽日志 | 活跃（`HookLogService.GenerateAndSaveHookLogsAsync`） |
| FCM026/027/028/030 | Add/Audit/Post均为直通基类，无自定义联动 | 无自定义联动逻辑 |

## 5 Controller与DoAction端点表

| 模块 | 端点 | 业务含义 |
|------|------|----------|
| FCM022_HSAdjustController | 标准CRUD+Audit/UnAudit | 调整单生命周期 |
| FCM023_HSPurShareExpenseController | 自定义DoAction（`AssignmentHandle.ProcessAsync`入口，具体端点名本组未展开Controller文件确认，留白） | 触发分摊 |
| FCM024_HSPurHookController | 标准CRUD（除Delete挂`DeleteAop`外全直通） | 只读日志查询 |
| FCM026/028/030各自Controller | 标准CRUD + `SaveHSStkIndex`/`GetPrice`/`CheckExpenseTabDisplay` | 入库核算保存与取价 |

## 6 二开指南

**扩展点**：
- 新增取价策略：在`HSPriceHelper`里新增`BatchGetXxxPrices`方法，并在（未定位到的）路由入口注册。
- 新增费用项目：直接在FCM015_Fexpense新增记录，无需改代码。

**开发约束（铁律）**：
- 四张入库核算单据（FCM026/027/028/030）不要各自重复实现取价逻辑，统一委托`HSCommon`/`HSPriceHelper`，否则会破坏"取价策略集中管理"这条设计原则（见册A范式总结）。
- FCM023分摊的CASE 9过滤条件（`matchedStock`变量）目前未生效（见2.2），二开改动这部分逻辑前必须先确认业务期望的过滤范围，不要想当然认为现状就是"设计如此"。

## 7 技术风险

- **CASE 9过滤条件计算但未使用**（`AssignmentHandle.cs`L94-95）：`matchedStock`变量按`fWeight>0`过滤后没有被传入`ExecuteDirectAssignment`，实际传入的是`request.InvDoc`全集，权重为0或负的库存单理论上仍会参与分摊（分到0元，不会报错，但语义上与"按权重分配"字面不完全一致）。
- **SQL字符串插值**（`FCM026_InStkCostHSBusiness.cs`L216）：`$"SELECT fValue FROM dbo.T_Fi_SysPara WHERE fFinTypeCode='FP' AND fBukrs={fBukrs} AND fAcctSystemID={fAcctSystemID} AND fAcctPolicyID={fAcctPolicyID} AND fKey='IsFPEnable'"`——三个int变量拼接，风险相对低，但延续系统性SQL拼接惯例（累计已跨质量/计划/财务/成本四模块，本组是第七例左右）。
- **totalWeight<=0静默丢弃**（`AssignmentHandle.cs`L132-135）：`ExecuteDirectAssignment`直接`return null`，调用方`ExecuteAssignment`（L98）判断非null才加入结果集，该应付单会在没有任何错误提示的情况下被跳过分配，操作人员只能靠核对返回消息里的单号数量发现异常。
- **HookLogService内部实现未展开**：本组只确认了它被调用的位置和返回值结构（`response.HookNos`/`response.Docs`），具体怎么把分摊结果落成FCM024日志表的行，本组代码范围内未读取该类源文件，如需二开核对钩稽日志字段来源需另行阅读`HookLogService.cs`。

## 8 跨模块影响点

- FCM026/028/030的取价能力（`HSPriceHelper`）与成本链上一组`FCM001/002`标准成本引擎（`StdCost_Core.Calculator`）是两套独立系统——标准成本算的是"应该值多少钱"（BOM静态展开），存货核算算的是"账上实际记了多少钱"（多策略取价），两者服务的目的不同，不要混淆（对应册C范式24"公式三种含义"同类的"两套看似相关实际独立"提醒）。
- FCM023采购费用分摊的输入（应付单`AP`集合）与采购链已讲过的APM001/PUM020应付单是同一批数据的消费端，具体是不是直接查`APM001_PayAble`表，本组代码范围内`HSPurShareExpenseItem`的构造来源未展开确认，留白。
- FCM022存货核算调整的CO期间校验，与财务链GLM042总账结账、上一组FCM021存货核算结账、FCM017库存冻结，是第四把独立的期间锁（账务类别代码"CO"，专属于本组调整单），进一步印证册C"多把期间锁并行不重叠"的结论。

## 附录 实体速查表

| 表 | 关键字段 |
|----|----------|
| HSAdjust | fHSAdjID, fHSAdjNO, fBukrs, fAcctSystemID, fAcctPolicyID, fAdjOrdKind, fAdjType, fDate, fCurrCode, fSndCurrCode, fHSCalcID |
| HSAdjust_Item | fHSAdjItmID, fPlantID, fProdID, fLocID, fLocationID, fRefUID, fTrCurrCode, fAdjAmt, fAdjTrAmt, fAdjSndAmt, fHSRangeID, fHSRangeItmID |
| HSAdjust_Exp | fHSAdjItmID, fExpID, fSeqNo, fAmt, fTrAmt, fSndAmt |
| HSPurShareExpenseItem | fAPOrderNo, fDocNo, fFinalAmt, fFinalTrAmt, fFinalSndAmt |
| HSPurShareExpenseStock | fWeight, fFinalTrAmt, fCurrAmt, fCurrFinalTrAmt, fCurrSndAmt |
| InStkCostHsMst/InStkCostHS（FCM026） | 落库主表+明细，费用页签走ExpenseItem |
| WWInStkHSMst/WWInStkHS（FCM028） | 委外入库对应结构 |
