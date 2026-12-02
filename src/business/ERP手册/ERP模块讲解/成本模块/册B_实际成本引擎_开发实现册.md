# 实际成本引擎（ZURU_FPHS）· 开发实现册

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《实际成本引擎 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 项目结构与数据实体

源码路径：`D:\Company-Project\s01-erpservice\Business\FCM\ZURU_FPHS\`，四个子项目：

```
FPHS_Common/    ← FPHSError.cs（结果/错误包装类）、FPHSLog.cs（日志）
FPHS_Core/      ← Calculator.cs（主类，事件/日志）+ Calculator.Calc.cs/.NonProd.cs/.AuxProd.cs/.BasicProd.cs/.Weight.cs/.Reader.cs/.Reader.Parts.cs/.Result.cs（partial class，按职责拆文件）
                  CalcExpressService.cs（表达式求值器，独立类不属于Calculator）
                  CalcHandleService.cs（唯一持有ISqlSugarClient的编排层，真正做DB读写）
                  DbObjConvert.cs（DataTable↔实体转换）
FPHS_Entity/    ← 纯内存实体：BOMMst/BOMItem、AllocStdMst/AllocStdSetItem/AllocStdDataItem、
                  InOutPutItem、WorkHoursItem、WkActivityDataItem、CostExpRel、CoCenterGroup、
                  ByProdCostItem、EquCoefItem、ExpCollectItem、ProdGroupItem等——均无[SugarTable]落库特性
FPHS_Model/     ← BasicModel\FPHSArgs.cs（入参打包）、ComputingModel\（ExpAllocProcSend/Rec、
                  ExpAllocResultSend/Rec、ExpAllocRst、CostCenterWeight、WeightCalcByDimID、WeightFml等运算中间结构）
```

**关键判断：`FPHS_Core`下除`CalcHandleService.cs`外，全部零`SqlSugarClient`引用**（`grep -c "SqlSugarClient" *.cs`确认）。`Calculator`系列类是纯内存计算器，真实的数据库读写全部收口在`CalcHandleService.cs`一个类里，这个架构和`ZURU_MRP`（纯内存+外部Common层做IO）是同一种设计范式，和`ZURU_STKHS`（Calculator自己也直连DB）不是同一种。

## 2 触发入口与调用链（源码深读）

本引擎没有Controller、没有DoAction，触发方在仓库另一个位置：`ZURU_ERP.Base\ZURU_ERP.Base.BusinessCommon\FCM\TaskCoordinator\FCM096_JobService.cs`。这是"一键自动核算"FCM096的任务编排类，用Redis哈希表记录十个步骤（`fStepNo_0/11/12/21/22/31/41/51/61/71/81`）的执行状态。**确认的步骤→引擎绑定表（全仓库grep验证，非推测）**：

| 步骤号 | 名称 | 调用的引擎类 |
|--------|------|--------------|
| fStepNo_0 | 期末关账（`HandleCloseAsync`） | 自有逻辑，不调外部引擎 |
| fStepNo_11 | 存货数据准备 | `STKHS_Core.CalcHandleService` |
| fStepNo_12 | 产品成本数据准备 | 自有逻辑 |
| fStepNo_21 | 零成本单据处理 | 自有逻辑 |
| **fStepNo_22** | **费用分摊** | **`FPHS_Core.CalcHandleService`（本册主角，唯一调用点）** |
| fStepNo_31 | 采购核算 | `STKHS_Core.CalcHandleService` |
| fStepNo_41 | 成本核算 | `STKHS_Core.ACHS.ACCalcHandleService` |
| fStepNo_51 | 差异调整 | 自有逻辑 |
| fStepNo_61 | 生成凭证 | 自有逻辑（推断复用GLM013机制，本组未逐字核对） |
| fStepNo_71 | 期末对账（`HandleCheckAsync`） | 自有逻辑 |
| fStepNo_81 | 期末结账（`HandleEndAsync`） | 自有逻辑 |

**这张表纠正了一个容易产生的误解**：不要以为"实际成本引擎"（本册标题）就是第41步"成本核算"背后的引擎——第41步用的是`STKHS_Core.ACHS`，不是`ZURU_FPHS`。`ZURU_FPHS`只服务于第22步"费用分摊"，是成本核算的上游输入，不是成本核算本身。命名上"实际成本"这个说法是本知识库为了和"标准成本引擎ZURU_StdCost"对应而使用的归类名，不是源码自己的叫法——源码里它就是费用分摊引擎。

`FCM096_JobService.cs`第22步方法体内的调用（约L367-368）：
```
FPHS_Core.CalcHandleService calcHandleService = new();
FPHS_Core.CalcHandleService.ReadDataParam readDataParamparam = new() { ... };
```
构造参数后调用`calcHandleService`的读取/计算/保存方法链，读取阶段依次执行三条存储过程（`CalcHandleService.cs`）：
- L207：`exec SP_COHS_ExpAlloc_GenHSVerNo @fCalcDimID={param.fCalcDimID},@RtnTblResult=1`——生成本次计算版本号
- L242：`exec SP_COHS_ExpAllocCheckData @fHSProcID='{param.fHSProcID}',@bShowRst=1,@UserCode='{param.fUserCode}',@UserName='{param.fUserName}'`——前置数据校验
- L277：`exec SP_COHS_ExpAllocReadData @fHSProcID={param.fHSProcID}`——真正取数

**【伪代码提炼，逐字源码见CalcHandleService.cs L185-341】**
```
ReadDataAsync(param, db)
  执行SP_COHS_ExpAlloc_GenHSVerNo → 拿到本次计算版本号fHSVerNo
  执行SP_COHS_ExpAllocCheckData → 前置数据是否齐全的校验，不齐全则记日志返回失败
  执行SP_COHS_ExpAllocReadData → 拿到源数据DataSet
  返回ReadDataResult（含DataSet）
```

算完之后落库路径（`SaveData_FPHS`/`SaveData_Part1`/`SaveData_Part2`/`SaveTableDataAsync`，L341-850区间）最终调用`SP_COHS_SaveExpAlloctResult`（L742，`_db.Ado.UseStoredProcedure().GetDataSetAllAsync`）。**存储过程内部的具体取数/写数逻辑本册代码范围不可见，是明确的知识边界，与MRP/STKHS两个引擎相同的处理方式，不猜测字段映射。**

## 3 核心算法：三级瀑布式分摊

入口：`Calculator.cs` L119 `public async Task<FPHSError> CalcExpAlloct(FPHSArgs _STKHSArgs)`。真实调用顺序（三个partial class文件）：

1. **`CalcAllocExp_NonProd`**（`Calculator.NonProd.cs` L21）——非生产成本中心费用分摊，接收方限定到成本中心颗粒度。
2. **`CalcAllocExp_AuxProd`**（`Calculator.AuxProd.cs` L20）——辅助生产成本中心分摊，接收方细到"成本中心+作业活动"；内部`CalcAllocExp_ByWActivityID`（L246）专门处理按作业活动量分摊的子路径。
3. **`CalcAllocExp_BasicProd`**（`Calculator.BasicProd.cs` L20）——基本生产成本中心分摊，接收方细到"成本中心+产品"；内部`CalcAllocExp_FixedWO`（L191）处理分摊到固定工单的最后一跳。

这条链路与源码注释（`Calculator.Weight.cs` L29-35）完全对应：
```
//非生产成本中心费用分配，限定接收方，细到 成本中心
//辅助生产成本中心费用分配，限定接收方，细到 成本中心，作业活动
//基本生产成本中心费用分配，限定接收方，细到 成本中心，产品
//NonProduction → AuxProduction / BasicProduction
//AuxProduction → BasicProduction
//BasicProduction → WorkOrder
```

**权重取值（`GetWeightQty`，`Calculator.Weight.cs` L20-244）逐字深读**：

```csharp
// L57-78：权重来源=投入产出表时
if (allocStdSetItem.WeightSrcTable == WeightSrcTable.InOutPutItem)
{
    inOutPutItem = prjSolution.mObjDictData.dictInOutPutItem_fDocItemID[iDocItemID];
    if ((allocStdSetItem.allocStdMst.fCalcExpress + "").Trim() == "")
    {
        dWeightQty = inOutPutItem.GetValueByField(allocStdSetItem.allocStdMst.fFieldID + "");
        bFind = true;
    }
}
```
`fCalcExpress`为空时直接取字段值（`GetValueByField`反射取值）；不为空时走计算式分支（L146-184）：

```csharp
// L152-178：把"[1] + [2]"里的每个[N]替换成该分摊标准的真实计算值
string[] sArr = sTmp.Split(' ');
foreach (var sFml in sArr)
{
    if (sID.Contains("[") && sID.Contains("]"))
    {
        int.TryParse(sID.Replace("[","").Replace("]",""), out iAllocStdID);
        var allocStdMst = prjSolution.mObjDictData.dictAllocStdMst_fAllocStdID[iAllocStdID];
        (fPHSError, dCurValue) = await GetCostObj_WeightFldVal(prjSolution, expAllocProcSend, inOutPutItem, workHoursItem, wkActivityDataItem, allocStdMst);
        sCalcExpress = sCalcExpress.Replace(sFml, dCurValue + "");
    }
}
// L181：字符串已经是纯数字算式，交给表达式引擎求值
fPHSError = await calculator.CalculateAsync(sCalcExpress);
```

**表达式求值器`CalcExpressService.cs`**（55行核心逻辑之外的独立类）不依赖任何数据库或反射，是手写的词法分析（正则`TokenRegex`识别数字/运算符/括号）→调度场算法转后缀（`InfixToPostfix`）→后缀求值（`EvaluatePostfix`）三段式实现，只支持`+ - * / ^`和括号，`/`除零会抛`DivideByZeroException`（L252-255用`1e-10`容差判断）。**这是本系统"公式"一词的第五种实现方式**（此前四种：PPM015文字预览不计算/GLM015编译SQL筛选条件/AAM折旧`DataTable.Compute`反射求值/FCM034的`fCalcExpress`本身作为跨记录ID引用被本层消费）。

## 4 审核联动全景

不适用——本引擎无Add/Audit/Post生命周期，是被FCM096任务编排调用的纯计算类库。

## 5 Controller与DoAction端点表

不适用——本引擎无独立Controller。触发路径是`FCM096_JobService`（位于`ZURU_ERP.Base.BusinessCommon\FCM\TaskCoordinator\`，不在`Business/FCM`模块目录下，这本身也是一个值得记住的位置模式：跨步骤编排类没有和某个FCM0xx模块绑在一起，而是放在Base层的公共位置）在第22步内部`new FPHS_Core.CalcHandleService()`直接调用，不经过`business.DoAction`反射路由。

## 6 二开指南

- 新增一种权重来源：需要在`WeightSrcTable`枚举加值，并在`GetWeightQty`（`Calculator.Weight.cs`）里加一个`if/else`分支，同时在`FPHS_Entity`补一个对应的内存实体类。
- 修改分摊表达式语法：改`CalcExpressService.cs`的`TokenRegex`和`EvaluatePostfix`，注意它是纯数字后缀求值器，不支持变量名——如果要支持变量名直接求值（不用先字符串替换），需要重新设计。
- **铁律**：任何新增的分摊路径都必须遵守"非生产→辅助生产→基本生产→工单"单向结转，不能加反向引用，否则会破坏本引擎从设计上规避掉的环形分摊问题。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| SQL字符串插值 | `CalcHandleService.cs` L242、L277等，`exec`语句用`$"..."`拼`@UserCode='{param.fUserCode}'`等参数 | 本系统系统性SQL拼接问题的又一实例（已跨质量/计划/财务/成本四模块多处出现），字符串参数被直接嵌入SQL文本，存在SQL注入面 |
| 语法校验器未接入 | `FCM034`的`ValidateExpressionWithDetails`（COFP配置册已记录）没有调用点，本引擎的`CalcExpressService`本身对非法表达式只靠try/catch兜底，不做语法预检 | 非法`fCalcExpress`只有在实际跑到这个标准时才会报错，不是保存时就能发现 |
| 存储过程黑箱 | `SP_COHS_ExpAlloc_GenHSVerNo`/`SP_COHS_ExpAllocCheckData`/`SP_COHS_ExpAllocReadData`/`SP_COHS_SaveExpAlloctResult`内部逻辑C#代码不可见 | 知识边界，未越权猜测字段映射 |
| 步骤61"生成凭证"实现细节 | 本组未逐字核对是否真的调用GLM013机制 | 留白，与财务链"凭证与结账"册的结论保持一致但未逐字交叉验证 |

## 8 跨模块影响点

- **上游**：COFP配置系列（FCM034分摊标准定义、FCM047分摊标准设置、FCM050/051/055/058四类采集数据）提供本引擎的全部输入参数。
- **下游**：本引擎的分摊结果是FCM096第41步"成本核算"（`STKHS_Core.ACHS`）计算工单/产品实际成本的输入之一，不是最终成本本身。
- **同级**：与`STKHS_Core`（步骤11/31/41）是同一条一键核算流水线上的兄弟引擎，不是继承或调用关系。
- **潜在风险**：`STKHS_Core.ACCalcHandleService.cs`此前被发现单向引用`FCM096`命名空间（成本链事实库已记录），本组确认FCM096是主动发起方，反向调用链已理清，不再是悬而未决的留白。

## 附录：核心内存实体速查

| 实体 | 用途 | 关键字段 |
|------|------|----------|
| `AllocStdMst` | 分摊标准定义 | `fAllocStdID`、`fCalcExpress`、`fFieldID` |
| `AllocStdSetItem` | 分摊标准设置（哪个来源表、哪种权重） | `WeightSrcTable`、`allocStdMst` |
| `AllocStdDataItem` | 自定义分摊标准的具体数值 | `fWOrderDimID`、`fCoGrpID`、`fQty` |
| `InOutPutItem` | 投入产出采集数据 | `fWOrderDimID`、`fCoGrpID` |
| `WorkHoursItem` | 实际工时归集数据 | `fWOrderDimID`、`fCoGrpID` |
| `WkActivityDataItem` | 作业活动数量数据 | `fWActivityID`、`fCoGrpID`、`fQty` |
| `CostExpRel` | 成本费用关系 | 与COFP配置册FCM038/040对应的内存镜像 |
| `ExpAllocProcSend`/`ExpAllocProcRec` | 分摊过程的发送方/接收方中间结构 | 贯穿三级分摊传递 |
| `ExpAllocResultSend`/`ExpAllocResultRec` | 分摊结果的发送方/接收方结构 | 落库前的最终形态 |
