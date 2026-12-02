# 工作台与生产数据采集 · 开发实现册

FCM031_COHSWorkbench ｜ FCM050_COFPWorkHours ｜ FCM051_COFPWkActivityData ｜ FCM053_COFPByProdCost ｜ FCM054_COFPEquCoef ｜ FCM055_COFPInputQty ｜ FCM056_COFPWoStockQtyQuery ｜ FCM057_COFPWipData ｜ FCM058_COFPWoInOutPut ｜ FCM060_COFPExpImport ｜ FCM061_COFPImportExp ｜ FCM062_COFPExpCollect

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《工作台与生产数据采集 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 FCM031 存货核算工作台（`FCM031_COHSWorkbench`，实体表名见Model同名类）

主表字段基本是核算体系/公司/会计政策/年度期间等定位字段（与本组其它表同构，见1.7通用定位字段组），无特殊业务字段。

### 1.2 FCM057 在制品盘点（`COFPWipData` → `T_Co_FP_WipData_Master`）

| 字段 | 落库 | 说明 |
|------|------|------|
| fWipDataID | 落库，主键自增 | |
| fWipDataNo | 落库 | 单号 |
| fYearPeriod | **不落库**（`IsIgnore=true`） | 会计期间的展示态，真实定位靠fYear+fPeriod |
| fAcctSystemID/fAcctSystemNo/fAcctSystemName | 前者落库，后两者不落库 | 编号/名称是查询时联表回填的展示字段 |
| fBukrs/fBukName | 前者落库后者不落库 | 同上模式 |
| fYear/fPeriod | 落库 | 会计年度/期间 |
| fEndInitKey | 落库 | 期初期末标识 |

（`fAcctSystemNo/Name`、`fAcctPolicyNo/Name`、`fBukName`这类"ID落库+编号名称不落库"的字段对，是本组几乎所有表的通用模式，后文不再逐表重复列出。）

### 1.3 FCM058 投入产出（`COFPWoInOutPutMst`→`T_Co_FP_InOutPut_Master` / `COFPWoInOutPutItem`）

明细表关键字段：`fWOrderID`/`fWOrderNo`/`fWOrderSeqNo`（关联生产链工单）、`fProdID`/`fProdCode`/`fRefUID`（产品与参考单位）、`fBeginWipQty`（期初在制）、`fStockQty`（本期入库）、`fPassQty`/`fBadQty`/`fScrapQty`/`fRetQty`（合格/不良/报废/退回四向出口）、`fCoGrpID`/`fCoGrpCode`（成本组）。

### 1.4 FCM053 副产品定额成本（`FCM053_COFPByProdCostDTO`，Mst+两个明细`lstItem1`/`lstItem2`）

`lstItem1`带唯一性校验参与字段（核算体系+公司+会计政策+产品维度）；`lstItem2`带`fTPrice`（定额单价，Add时若为空自动置0）、`fCostItemID`（成本项目，同样若为空置0）。

### 1.5 FCM054 设备当量系数（结构与FCM053高度同构：`COFPEquCoefExp`/`COFPEquCoefItem`/`DuplicateItemInfo.cs`文件名与FCM053逐一对应）

两模块的Model/Services目录文件名几乎一一对应（`ByProdCostValidService`↔`ByCOFPEquCoefValidService`，`DuplicateItemInfo.cs`两边都有独立一份），是同一套设计思路的两次平行实现，不是共享代码——各自维护一份几乎相同的校验逻辑。

### 1.6 FCM060/061/062 费用导入采集链实体

- FCM060：`COFPExpImport`主表 + `COFPExpImport_Item`明细 + `T_Co_FP_Expense_Import_Acc`（账户维度）+ `T_Co_FP_Expense_Import_CoGrp`（成本组维度）+ `T_Co_FP_Expense_Import_Exp`（费用项维度）+ `T_Co_FP_Expense_Import_Text`（文本备注），一张配置头挂四张维度关联表。
- FCM061：`FCM061_COFPImportExp`（`fExpImpID`/`fYear`/`fPeriod`/`fCurrCode`/`fSndCurrCode`/`ColRef`），是"执行导入"的参数载体，不是数据仓库。
- FCM062：`COFPExpCollect`主表 + `COFPExpCollect_Item`明细 + `T_Co_FP_Exp_Collect_Order`（采集关联的工单/订单维度），`AmtConvertModel.cs`暗示涉及金额换算（本币/原币/第二本币，参照财务链已确认的三币精度机制）。

### 1.7 通用定位字段组

本组所有表几乎都携带同一套"多组织定位"字段：`fAcctSystemID`会计核算体系、`fBukrs`公司、`fAcctPolicyID`会计政策、`fYear`/`fPeriod`会计年度期间；对应的`XxxNo`/`XxxName`编号名称字段全部标`[SugarColumn(IsIgnore = true)]`不落库，是查询时联表回填的展示字段，不是真实数据。

## 2 生命周期与源码深读

### 2.1 FCM031工作台——全方法直通基类（无自定义逻辑）

```
FCM031_COHSWorkbenchBusiness.cs（全文186行）
  Add/Update/Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/
  Import/Export/Post/UnPost/Close/UnClose
    → 全部 return await _businessBase.XXX(entity);  （L30-174，逐一对照，无一例外）
  CommonQuery（L181-184）→ 同样直通 _businessBase.CommonQueryAsync
```
【伪代码提炼，逐字源码见L15-186】该文件是IBusiness接口的最小实现样板，找不到任何自定义判断分支。L29有一行被注释的`//[CusAction(nameof(AddAop))]//新增前后的切面`——切面从未启用，这是死代码第三种形态（特性注释、类文件本身也不存在对应AddAop.cs，实际是"从未创建过切面文件"，比"类文件完好但特性被注释"更进一步——本组目录下确认没有Actions文件夹）。

### 2.2 FCM053副产品定额成本——三处唯一性校验的真实调用点

```
Add（L30-52）
  归零：lstItem1.fTPrice ??=0；lstItem2.fCostItemID ??=0
  → new ByProdCostValidService(db).ValidateCombinationUniqueAsync(Mst, lstItem1)  L44
  → 校验通过才调 _businessBase.Add

Update（L59-88）
  → _businessBase.Update 先执行
  → 成功后如果改了lstItem2：UpdateService.UpdateTPriceAsync(fByProdCstID) 更新产品价格  L70-71
  → 成功后如果改了lstItem1：重新GetAllDetail1DataAsync查当前全部明细 → 再校验一次唯一性  L74-84

Enable（L146-159）
  → 同样重新查全部明细 → ValidateCombinationUniqueAsync
  → 失败时 msg 前缀"启用失败，原因:"
```
【伪代码提炼，逐字源码见L30-160，方法名与参数已核对】设计意图：新增时校验的是"即将写入"的数据，编辑/启用时校验的是"数据库里实际存在"的全量数据，两种校验的数据来源不同，不是同一段代码复用。

### 2.3 FCM061导入执行——存储过程调用与输出参数模式

```
ImportService.ProcessAsync（L29-60+）
  组装SugarParameter：fExpImpID/fYear/fPeriod/fUserID/fUserName/CurrCode/SndCurrCode/fIsMergeImport
  + 两个Output参数 @fok(bool)/@fmsg(string,4000)
  → db.Ado.UseStoredProcedure().GetDataSetAllAsync("usp_CollectExpenseFromGL", paramList)
  → 读回@fok/@fmsg填充ApiResult.success/msg
```
【伪代码提炼，逐字源码见L29-60，存储过程名`usp_CollectExpenseFromGL`原文摘录】真正"怎么从总账取数、按什么规则映射到成本模块"的逻辑在存储过程内部，C#层看不到，是本组的知识边界，不编造映射细节。

## 3 转单机制

本组12个模块之间**没有系统自动流转的TransOrder过滤器**（不同于采购链PUM008→PUM005那种带SQL条件的自动转单）。FCM060→FCM061→FCM062是人工分别操作三张独立单据的三段式流程，彼此靠业务操作顺序衔接，代码层没有强制的"上一步必须审核才能进下一步"闸门（本组代码范围内未找到这类校验，如实标注，不排除在Actions切面外的更上层校验，留白）。

## 4 审核联动全景

本组模块的Audit/UnAudit方法（除FCM053外）全部直通`_businessBase`，无自定义联动逻辑。FCM053的Enable动作带唯一性重新校验（见2.2），是本组唯一一处审核类动作携带业务规则的案例。其余（FCM050/051/054/055/057/058/060/062）Audit/Post均为标准框架直通，未发现联动其他单据的代码。

## 5 Controller与DoAction端点表

| 模块 | Controller | 特殊端点 |
|------|-----------|----------|
| FCM031 | `FCM031_COHSWorkbenchController`（`InitController`基类） | 无自定义端点，纯泛型CRUD路由 |
| FCM053 | 同基类模式 | `CommonQuery`覆写处理"复制清空单号"逻辑（见业务册4.1） |
| FCM054 | 同基类模式 | 与FCM053平行结构 |
| FCM057/058/050/051/055 | 同基类模式 | 无发现自定义端点 |
| FCM060 | 同基类模式 + `DataService.cs` | 具体自定义DoAction名称未逐一枚举，留待需要时查`DataService.cs` |
| FCM061 | 同基类模式 | 真正干活的是`ImportService.ProcessAsync`，通过标准Import/DoAction入口调用 |
| FCM062 | 同基类模式 + `CommonService.cs` | 同上，留待需要时查`CommonService.cs` |
| FCM056 | 同基类模式 | 命名"Query"，推断为纯查询工具，本组未展开其内部实现（不越权断言） |

## 6 二开指南

**扩展点**：
- 新增分摊维度时，FCM053/054这类"唯一性校验+定额/系数明细"的模式可以直接复制（`ValidService`+`GetDataService`+`DuplicateItemInfo`三件套），但要注意两边目前是独立维护，不共享代码，新增第三个同类模块前应考虑先把这套模式提炼成公共基类，减少未来的"跨模块重复声明"维护成本。
- 新增费用导入来源（比如从别的外部系统导入而不是总账）时，应遵循FCM060(配置)→FCM061(执行)→FCM062(汇总)的三段式分工，不要把三件事塞进一个模块。

**开发约束（铁律）**：
- 本组表的`fAcctSystemID`/`fBukrs`/`fAcctPolicyID`三级定位字段必须同时校验，不能只判断其中一两个，否则会在多组织场景下把数据串到别的公司/政策下。
- `fTPrice`/`fCostItemID`这类"允许为空自动置0"的字段，写入前必须显式处理`??`，不能依赖数据库默认值（数据库层未见默认值约束）。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| 数量守恒无强制校验 | FCM058投入产出（`COFPWoInOutPutItem`各字段） | 期初在制+入库=合格+不良+报废+退回 这条关系代码层未见校验方法 |
| 校验时序（先落库后校验） | FCM053.Update（L59-88） | `_businessBase.Update`先执行，唯一性校验在之后才做，冲突时数据已落库，只是返回时告知失败——继承自本轮已多次记录的"先执行后校验"系统性写法 |
| 死代码：从未创建的切面 | FCM031（L29注释`[CusAction(nameof(AddAop))]`，目录下无Actions文件夹） | 比"类文件完好但特性被注释"更彻底——连类文件本身都不存在 |
| 存储过程知识边界 | FCM061 `usp_CollectExpenseFromGL` | 总账到成本模块的取数映射规则在存储过程内部，本组代码范围看不到 |

## 8 跨模块影响点

- **→生产链**：FCM057在制品盘点、FCM058投入产出的`fWOrderID`直接关联生产链PPM001/PPM002工单；`fBeginWipQty`/`fStockQty`衔接生产链已讲过的PPM011完工入库。
- **→财务链（GLM）**：FCM061通过`usp_CollectExpenseFromGL`把总账实际发生的费用凭证拉入成本模块，是财务链与成本链之间除"凭证生成"外的第二条数据流向（这次是反向：从GLM读数据进FCM，而不是FCM生成凭证写入GLM）。
- **→成本模块下一组（FCM096一键自动核算）**：本组全部12个模块产出的数据（工时/活动量/投入产出/在制盘点/副产品定额/设备当量/已采集费用）都是FCM096运算管线里"存货数据准备"/"产品成本数据准备"/"费用分摊"几个步骤的输入，本册不展开FCM096自身机制，只标注这条依赖关系。
- **→分摊标准（FCM034/047，已完成）**：FCM062采集汇总出的费用池，是FCM034分摊标准算法的直接输入对象。

## 附录 实体速查表

| 模块 | 主要实体类 | 物理表 |
|------|-----------|--------|
| FCM031 | FCM031_COHSWorkbench | 见Model同名类（未在本组重点核实表名） |
| FCM050 | COFPWorkHours/COFPWorkHours_Item | `ZURU_ERP.Base.BusinessModel.FCM.FCM050`命名空间下 |
| FCM051 | COFPWkActivityData/_Item | 同上FCM051命名空间 |
| FCM053 | COFPByProdCost/COFPByProdCostExp/COFPByProdCostItem | 模块本地Model，非BusinessModel共享声明 |
| FCM054 | COFPEquCoef/COFPEquCoefExp/COFPEquCoefItem | 模块本地Model |
| FCM055 | COFPInputQty/COFPInputQtyItem | 模块本地Model |
| FCM056 | FCM056_COFPWoStockQtyQuery | 模块本地Model，查询工具 |
| FCM057 | COFPWipData/COFPWipDataItem | `T_Co_FP_WipData_Master` |
| FCM058 | COFPWoInOutPutMst/COFPWoInOutPutItem | `T_Co_FP_InOutPut_Master` |
| FCM060 | COFPExpImport/_Item + 四张维度关联表 | `T_Co_FP_Expense_Import_*`（Acc/CoGrp/Exp/Text） |
| FCM061 | FCM061_COFPImportExp | 参数载体，非数据表 |
| FCM062 | COFPExpCollect/_Item | 主表+`T_Co_FP_Exp_Collect_Order`关联表 |
