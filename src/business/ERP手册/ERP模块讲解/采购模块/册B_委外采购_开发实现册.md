# 委外采购 · 开发实现册

PPM002_OutWorkOrder（委外工单）｜ PUM004_PurchaseOrder委外分支 ｜ PUM005_PurReceive委外分支 ｜ PUM006_PurchaseRet委外分支

![采购模块功能菜单](../../ERP模块菜单图片/采购模块.png)

![生产模块功能菜单](../../ERP模块菜单图片/生产模块.png)

![采购模块业务流程图](../../流程图/采购模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《委外采购 · 业务与设计册》与《全局精髓与模块关联册》（采购链收尾后产出）。

> **采购链v4.0重写至此收尾**——本册完成后，采购链五组（申请询价核价/采购订单/到货收料退货暂估/对账开票结算/委外采购）在v4.0标准下全部重写完毕，下一步是产出册C《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 委外工单与普通生产工单共表

`PPM002_OutWorkOrder`实体类标注`[SugarTable("T_PPD_Work_Order", "ZURU_ERP")]`——与`PPM001`普通生产工单**共享同一张物理表**。区分维度不是一个单一枚举字段，而是组合判断：`fVdrID`（委外供应商）有值即为委外；`fPurTypeCode`（采购类型编码）与BOM子件展开时的类型码配合决定该工单/该子件走哪条分支。这是本系统"同一张表按业务语义复用"范式在生产/采购交界处的又一次出现（另两处见"到货收料与退货暂估"册A第2.5节PUM005/PUM006、"采购订单"册相关分析）。

主表关键字段（与采购侧交互相关部分，完整124个字段以附录为准）：

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fVdrID | 委外供应商 | 落库，普通工单为空 |
| fWOrderID/fPWOrderID/fWOrderNo/fPWOrderNo | 本工单/上级工单ID与单号 | 落库，支持委外工单挂在某张生产工单之下 |
| fBomID | BOM版本 | 落库，决定用料清单展开结果 |
| fPurTypeCode | 采购类型编码 | 落库，与BOM子件类型码配合分流 |
| fIsPlanConfirmed/fPlanConfirmerID/fPlanConfirmDate | 计划确认三件套 | 落库，审核时若未确认自动补齐 |
| fIsConfirm | 完工确认标记 | 落库 |
| fWorkShop | 车间（决定成本中心） | 落库，审核前置校验字段 |
| fStatusCode/fCloseCode | 状态/结案代码 | 落库，标准生命周期字段 |

### 1.2 委外发料明细表T_PUD_OutsourcingOrder_Item（挂在采购订单委外分支下）

来源：`ZURU_ERP.Base.BusinessModel/Pu/PuOrder/PUM004_PurchaseOrder_OutsourcingOrder.cs`。

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fOutsourcingItemID | 主键 | 落库，自增 |
| fPoBillID/fPoItemID | 关联采购订单主表/明细行ID | 落库 |
| fCProdID/fItemProdID/fProdCode | 物料关联字段 | fProdCode等描述性字段`[SugarColumn(IsIgnore = true)]`不落库，运行时联查 |
| fPickQty/fBasePickQty | 应发数量（采购单位/基本单位） | 落库 |
| fStockQty/fBaseStockQty | 已领数量 | 落库 |
| fLocID/fLocationID | 发料仓库ID/仓位ID | 落库，fLocCode/fLocName等描述字段IsIgnore不落库 |
| fSendItemDate | 计划发料日期 | 落库 |
| fBomPQty/fBomCQty/fStdQty | 标准用量分母/分子/标准数量 | 落库，BOM比例计算的原始输入 |
| fBackFlushQty/fBaseBackFlushQty | 倒冲数量 | 落库，入库时反算写入 |
| fConsumeQty/fLossQty/fScrapQty | 消耗/损耗/报废数量 | 落库 |
| fIsBackFlush | 是否倒冲 | 落库 |
| fWOrderID | 关联生产工单ID | 落库，回指委外工单来源 |
| fCloseCode/fClose/fCloseID/fCloseNa/fCloseDate | 结案五件套 | 落库 |

## 2 生命周期与源码深读

### 2.1 委外工单审核：Audit方法总览

文件：`Business\PPM\PPM002_OutWorkOrder\PPM002_OutWorkOrder.Business\PPM002_OutWorkOrder.Business.cs`，`Audit`方法起始于L130，全文近2140行（到文件末尾L2269），是本册体量最大的单一方法，包含BOM展开、下级工单生成、用料单生成、委外申请单生成四条主线。以下只摘取与采购侧交互直接相关的片段，BOM展开算法本身（虚拟件继续展开、损耗率公式、替代料匹配等纯生产逻辑）不在本册展开。

前置校验（L141-164）：
```
L141-146：workOrder.fWorkShop为空 → 拦截"fPrDepartName_F13"+"NotNULL"（车间必填）
L150-155：车间对应部门的fPlantID为空 → 拦截"PPM001_CostCenter_CheckManufacture"（成本中心缺失）
L158-164：BOM类型=6（模具）→ 拦截"PPM001_MouldOrder_NotallowedAudit"（模具工单不允许在工单/委外工单审核）
```

参数加载（`ParameterLoad`内部方法，L428-474）——【伪代码提炼，逐字源码见L428-474】：
```
ParameterLoad()
  读取配置：CreateSubWorkOrder（生成下级工单）、ExpandWhenVirtual（虚拟件继续展开）、
           LossRateFormula、IssueSortByBom、ProdUnionMode、PlusScrap、
           CsdStockQty/CsdSafeStockQty/CsdWayQty/WayDiffMonths、
           CreateOutWorkOrder（=0委外走request_Master直生申请；=1委外走生成下级工单）、
           OutVdrID（委外供应商）、MakeSubWOrderSaveNo
  若AutoProdReplace=1 → 查询替代料清单（_Prod_Replace_Master/_Prod_Replace_Items）
  workOrderType ← BDM034_WorkOrderType表 fWOrderTypeID=3 且已审核 的 fWoTypeID
  orderType ← PurOrderType表 fIsWw=true 的那一条（L470）
  purOrderType ← orderType.fPuTypID；purOrderTypeCode ← orderType.fPuTypCode
```
业务翻译：`ParameterLoad`不是普通的参数读取样板，L470这一行是整个委外机制的关键锚点——它去`PurOrderType`表里找`fIsWw=true`的那一条记录，取出的`fPuTypID`/`fPuTypCode`就是后面生成委外采购申请单时要写进去的"委外"业务类型值。全系统只有这一处（以及PUM005/PUM006里对称的`fIsWw`判断）在真正定义"什么叫委外"。

### 2.2 BOM分流：自制走领料，委外走申请

`fPurTypeCodes`常量（L204）：`new string[] { "20", "30", "60" }`——加入用料清单的三种采购类型：20自制、30委外、60配置。`SetDetailEntity`（L523起）遍历BOM子件，命中`fPurTypeCodes`的子件调用`AddWorkIssueItem`（L872起）累加到领料单明细`entityMst`；同时（`AddPrOrderItem`，L1425起，未在本册摘录全文）把委外类型（30）的子件累加到`subPRDetails`列表。

生成动作（L346-378）：
```
L348-353：AddWorkIssueMaster() 组装领料单主表 → _businessBaseIssue.Add(entityMst) 生成PPM013领料单，失败即整体失败返回
L354-378：若subPRDetails.Count > 0（存在委外类型子件）：
            按fBuyerID分组 → 每组调用一次 AddPrOrderMaster()（L1391，组装request_Master主表）
            → subPurRequestDTO.lstItem1赋值该组明细
            → result = await _businessPuRequest.Add(subPurRequestDTO)（L372，真实调用IBusinessBase<PUM007_PurRequestDTO>.Add）
            → 任一组失败即整体失败返回，不做部分提交
```
业务翻译：这是委外机制里唯一一处真正跨模块的运行时调用——`PPM002_OutWorkOrderBusiness`构造函数（L47-54）里注入了`_businessPuRequest`（`IBusinessBase<PUM007_PurRequestDTO>`），审核方法直接在同一个事务/调用栈里`Add`了一张PUM007申请单。这不是消息队列或异步事件驱动，是**同步的进程内业务对象调用**，委外工单审核和委外申请单生成在时间上是原子的一次请求。

`AddPrOrderMaster`（L1391-1423）字段赋值【伪代码提炼，逐字源码见L1391-1423】：
```
AddPrOrderMaster()
  request_Master.fPrBillCode = SnowFlakeSingle生成的雪花ID字符串
  request_Master.fBukrs = workOrder.fBukrs
  request_Master.fDepartID = workOrder.fWorkShop
  request_Master.fPRSrcType = "2"           // 申请来源=工单
  request_Master.fSourceNo = workOrder.fWOrderNo   // 来源单号=委外工单号
  request_Master.fPuTypID/fPuTypCode = purOrderType/purOrderTypeCode   // 委外业务类型
  request_Master.fRequestBuyerID = employee.fEmpID
  request_Master.fRemark = "工单审核生成"
  request_Master.fStatusCode = 0；fCommitCode = 0；fCloseCode = 0   // 全部从"未提交"状态起步
```
业务翻译：生成的申请单和人工手填的申请单没有任何特殊标记区分"我是自动生成的"，唯一线索是`fPRSrcType="2"`（来源=工单）、`fSourceNo`回指工单号、`fRemark`固定写"工单审核生成"。采购员在PUM007列表里看到这张单，就是一张普通的待处理申请，走正常的转报价/核价/订单流程，只是业务类型字段已经被锁定成委外。

### 2.3 委外收货的倒冲反冲：CheckFlushVaild与GenerateAPBill

文件：`Business\PUM\PUM005_PurReceive\PUM005_PurReceive.Business\PUM005_PurReceiveBusiness.cs`。

`CheckFlushVaild`（L2037-2054）源码原文：
```csharp
private async Task<ApiResult> CheckFlushVaild(List<PUM005_PurReceiveFlush> lstFlush)
{
    ApiResult result = new ApiResult { status = 200, success = false };
    List<int?> os_locIds = lstFlush.Select(p => p.fLocID).ToList();
    var os_warehouse = await _dal.Db.Queryable<T_Pub_Warehouse>().With(SqlWith.NoLock)
        .Where(p => os_locIds.Contains(p.fLocID)).ToListAsync();
    foreach (var flush in lstFlush)
    {
        var os_loc = os_warehouse.Find(p => flush.fLocID == p.fLocID);
        if (os_loc == null)
        {
            result.msg = _locator.GetResByLangPara(
                "委外订单 %0 未获取到委外仓库，可能由于未委外发料导致，请检查发料情况!", flush.fPoBillCode);
            return result;
        }
    }
    result.success = true;
    return result;
}
```
业务翻译：这个校验没有直接去查"发料单据是否存在"，而是间接查"发料明细上记录的仓库ID能不能在仓库主数据里找到对应记录"。如果委外发料流程正常走过，发料仓库会被正确设置并且能查到主数据；如果没走过发料流程，`fLocID`可能是默认值或未初始化，查不到仓库主数据，于是报出这条看起来像"配置缺失"、实际含义是"操作缺口"的错误消息。这是本组文档第二次出现"错误消息字面意思不等于真正触发原因"的情况（第一次见"到货收料与退货暂估"册A第2.10节的fReturnType注释不同步）。

`GenerateAPBill`（L2056起）里的委外分支（L2070-2073）：
```csharp
if (docMst.fTrType == "RCT-PO" || docMst.fTrType == "RCT-SUBP")
{
    apbill.fAPBillType = "AP";
    apbill.fAPSrcType = "20";
}
```
业务翻译：委外收货和普通收货在暂估应付单类型判断上被**并列处理**，没有单独的委外应付类型——这印证了册A第4.3节"委外与普通采购共享暂估机制"的结论，源码上就是同一个if分支，不是两套独立逻辑。

`fTrType`相关判断在本文件里出现超过20处（如L95/L105/L154/L169/L196/L229/L244/L332/L334/L399/L565/L690/L707/L747-748/L900/L1047/L1077），集中处理"修改/过账/审核/反审核时是否需要联动查找、更新配对的ISS-SUB反冲记录"，是全文件除主流程Post六步之外分布最广的分支判断。系统参数`IsWWRCTMoqTr`（L747-748附近）控制的分支：为1时委外入库额外处理调拨相关逻辑，为0时跳过，即委外入库不产生调拨单。

### 2.4 委外退货的类型校验：CheckOutSource

文件：`Business\PUM\PUM006_PurchaseRet\PUM006_PurchaseRet.Business\PUM006_PurchaseRetBusiness.cs`，`CheckOutSource`方法（L1030-1066）源码原文（核心分支）：
```csharp
private ApiResult CheckOutSource(PUM006_PurchaseRetDTO entity)
{
    var model = entity.Mst;
    List<int?> li = entity.lstItem1.Select(x => x.fPuTypID).ToList();
    if (!model.fTrType.IsNullOrEmpty())
    {
        var listType = new List<string>() { "ISS-PO", "ISS-SUBP" };
        if (!listType.Contains(model.fTrType))
            return ApiResult.Failed($"事务类型只能是ISS-PO 或 ISS-SUBP，请检查！");
        else if (model.fTrType == "ISS-PO")
        {
            var data = _dal.Queryable<PUM001_PurOrderType.PurOrderType>()
                .Where(x => li.Contains(x.fPuTypID) && x.fIsWw == true).Select(x => x.fPuTypID).ToList();
            if (data.Count > 0)
            {
                string fOrderNo = string.Join(",", entity.lstItem1.Where(x => data.Contains(x.fPuTypID)).Select(x => x.fPoBillCode).ToArray());
                return ApiResult.Failed($"采购订单{fOrderNo}为委外采购订单，请检查！");
            }
        }
        else if (model.fTrType == "ISS-SUBP")
        {
            var data = _dal.Queryable<PUM001_PurOrderType.PurOrderType>()
                .Where(x => li.Contains(x.fPuTypID) && x.fIsWw == false).Select(x => x.fPuTypID).ToList();
            if (data.Count > 0)
            {
                string fOrderNo = string.Join(",", entity.lstItem1.Where(x => data.Contains(x.fPuTypID)).Select(x => x.fPoBillCode).ToArray());
                return ApiResult.Failed($"采购订单{fOrderNo}不是委外采购订单，请检查！");
            }
        }
    }
    return ApiResult.Failed("", true);
}
```
业务翻译：**PUM006确实存在委外退货分支（`ISS-SUBP`），此前的疑虑已排除**。这个方法做的是"防串号"校验——退货单填的事务类型和它引用的采购订单的真实业务类型（普通/委外，靠`fIsWw`判断）必须一致，选了普通退货类型（ISS-PO）却引用了一张委外订单会被拦截，反过来选了委外退货类型（ISS-SUBP）却引用了一张普通订单也会被拦截，错误消息原文直接点名订单号，方便定位是哪一行数据填错了。全文件里`fTrType`的RCT-PO/RCT-SUBP、ISS-PO/ISS-SUBP判断还出现在L308-310、L1900-1919、L3323-3346、L3483、L4110-4180等约十余处，集中在汇总入库/退货数量的分组统计和数据源SQL的动态替换（L4110-4180一带用字符串`Replace`把数据源SQL模板里的`fIsWw=0`换成`fIsWw=1`，是典型的"用字符串替换拼动态SQL"的实现方式，可读性差但功能上是在按普通/委外切换数据源过滤条件）。

## 3 转单机制

### 3.1 委外工单 → 采购申请单（进程内直调，非标准转单过滤器）

与普通单据间"转单"依赖`TransOrder`目录下的过滤器类不同，委外工单到采购申请单这一步**没有独立的转单过滤器文件**，是审核方法内部直接`new PurRequest()`赋值+`_businessPuRequest.Add()`调用（见2.2）。字段映射关系：

| 委外工单侧 | 采购申请单侧 | 映射逻辑 |
|-----------|-------------|----------|
| workOrder.fWOrderNo | request_Master.fSourceNo | 来源单号回指工单号 |
| （固定值）"2" | request_Master.fPRSrcType | 硬编码来源类型=工单 |
| workOrder.fBukrs | request_Master.fBukrs | 直接带出公司 |
| workOrder.fWorkShop | request_Master.fDepartID | 车间即申请部门 |
| BOM委外子件（fPurTypeCode=30） | request_Master.lstItem1（明细行） | 按fBuyerID分组，一组生成一张申请单 |
| PurOrderType(fIsWw=true).fPuTypID/fPuTypCode | request_Master.fPuTypID/fPuTypCode | 委外业务类型硬性写入 |

### 3.2 委外收货 ↔ 委外反冲（同一Post动作内的双单据生成，非上下游转单）

`RCT-SUBP`收货单和`ISS-SUB`反冲单不是"甲单据审核后生成乙单据"的传统转单关系，而是**同一次Post过账操作内部生成的两条并列记录**，用`fOthOrdID`互相关联（见2.3）。业务翻译：读代码时不能按"先有收货单、后有反冲单，中间有个转单按钮"的直觉去找触发点，两者是同一个方法调用链的两个输出。

## 4 审核联动全景

| 触发单据/动作 | 联动生成 | 启停状态 |
|--------------|----------|----------|
| 委外工单审核（PPM002.Audit） | 领料单（PPM013，自制部分） | 活跃 |
| 委外工单审核（PPM002.Audit） | 采购申请单（PUM007，委外部分，fPuTypCode=委外类型） | 活跃 |
| 委外工单审核（配置CreateSubWorkOrder=1） | 下级工单 | 活跃，受系统参数开关 |
| 委外收货单Post（PUM005，fTrType=RCT-SUBP） | 反冲单（PUM005自身，fTrType=ISS-SUB） | 活跃，前提是发料仓库主数据存在 |
| 委外收货单Post（PUM005） | 暂估应付单（APM008_APBill，fAPBillType=AP） | 活跃，与普通收货共用同一生成逻辑 |
| 委外退货单Post（PUM006，fTrType=ISS-SUBP） | 红字暂估应付（fAPBillType=AP-RET） | 活跃，与普通退货共用同一生成逻辑 |
| 委外收货单Post（参数IsWWRCTMoqTr=1） | 调拨相关处理 | 活跃，受系统参数开关，=0时不产生 |

## 5 Controller与DoAction端点表

| Controller | 端点 | 业务含义 |
|------------|------|----------|
| PPM002_OutWorkOrderController | `CalPlanDate`（L27） | 计算委外工单计划日期 |
| PPM002_OutWorkOrderController | `DoOperation`（L34） | 通用操作入口，具体动作由DTO内`operation`字段决定，实际路由到业务层Audit等方法 |
| PPM002_OutWorkOrderController | `GetWipFishQty`（L41） | 查询在制/完工数量，供计划确认参考 |
| PPM002_OutWorkOrderController | `CommonUpdate`（L48） | 反射调用`business.DoAction("CommonUpdate", entity)`，标准DoAction路由 |
| PUM005_PurReceiveController | `Picking`（L50） | 委外/普通收货的拣货/发料相关查询与登记 |
| PUM005_PurReceiveController | `CalcMustBackFlushQty`（L56） | **专用REST端点，非DoAction反射**——前端主动请求"应倒冲数量"计算结果，业务层实现见`PUM005_PurReceiveBusiness.CalcMustBackFlushQty`（L1271起） |
| PUM006_PurchaseRetController | （标准CRUD端点，未见委外专用端点） | 委外/普通退货共用同一套Controller方法，业务层内部按`CheckOutSource`分流校验 |

## 6 二开指南

**扩展点**：
1. 若要新增委外的第三种物料流转形态（如"半委外"——部分工序委外、部分自制），应在`fPurTypeCodes`常量（L204）和BOM子件类型码体系里新增枚举值，同时`SetDetailEntity`/`AddWorkIssueItem`/`AddPrOrderItem`三个分流方法都要同步适配，遗漏任何一处会导致该类型物料既不进领料单也不进申请单。
2. `CalcMustBackFlushQty`已有独立REST端点，如果需要在收货前预览应倒冲数量（而不是等Post时才计算），可以复用这个端点而不必重新实现算法。

**开发约束（铁律）**：
1. 委外分支的判断入口高度依赖`PurOrderType.fIsWw`这一条配置数据，**不能硬编码某个`fPuTypID`数值**去判断委外——本册所有涉及委外识别的代码都是查`fIsWw`字段，新增代码必须遵循同一约定，否则一旦业务类型表新增/调整记录，硬编码判断会直接失效。
2. `fOthOrdID`配对的收货单与反冲单，任何针对收货单的删除/修改操作都必须联动处理配对的反冲单，不能只改一边。

## 7 技术风险

1. **委外工单Audit方法体量过大（近2140行）**：BOM展开、下级工单生成、领料单生成、采购申请生成四条主线全部揉在一个方法里，修改任意一条分支都有牵动其他分支的风险，建议后续重构拆分为独立的策略类（该目录下已有`Strategy`模式在PPM003/PPM005领料模块使用，可参考）。
2. **fIsWw=0/1的动态SQL字符串替换**（PUM006 L4110-4180一带）：用`.Replace(" pu.fIsWw=0", " pu.fIsWw=1")`这种字符串级替换来切换数据源SQL模板的过滤条件，一旦模板原文的空格/大小写有细微变化，替换会静默失败而不报错，是脆弱的实现方式。
3. **委外仓库校验是间接推断，不是直接校验**：`CheckFlushVaild`查的是仓库主数据是否存在，不是查"是否真的做过委外发料"，理论上如果发料仓库因为其他原因恰好存在主数据记录，即使没有真实发料这条校验也不会拦截——这是一个校验逻辑与业务意图之间存在缝隙的风险点。

## 8 跨模块影响点

- **对生产模块（PPM）的影响**：委外工单本身属于PPM，但审核动作直接写入PUM007（采购）——这是本册讨论的核心跨模块耦合点，PPM002业务类的构造函数直接注入了PUM的`IBusinessBase<PUM007_PurRequestDTO>`，属于强耦合的进程内直调，不是消息驱动的松耦合集成。
- **对库存模块（INV）的影响**：委外发料把物料从我方仓库转移到"委外仓库"，本质是一次库存位置变更；委外收货的反冲单（ISS-SUB）冲减的是同一个"委外仓库"的库存——库存台账上会出现这个特殊仓库的进出记录，盘点/对账时不能遗漏。
- **对成本模块（FCM）的影响**：委外加工费计入的是暂估应付/存货成本，最终随入库单价进入存货核算的加权平均计算，不单独作为一项费用科目核算——本册未展开FCM侧的具体计算，只提示这条影响链的存在。
- **对"到货收料与退货暂估"册的呼应**：本册第2.5节fTrType三态、第4.3节暂估共享机制，直接延伸自该册A第2.5/4.3节已确立的PUM005/006共表复用范式，两册应配套阅读。

对应《全局精髓与模块关联册》条目：同表复用范式、暂估机制、跨模块进程内直调范式（采购链收尾后填入具体编号）。

## 附录 实体速查表

**T_PPD_Work_Order（PPM002委外工单，与PPM001普通生产工单共表，仅列委外相关字段，共124字段，其余通用字段与生产模块工单一致）**：fBukrs公司、fVdrID委外供应商、fWOrderID/fWOrderNo本工单ID/单号、fPWOrderID/fPWOrderNo上级工单ID/单号、fPlanOrderID计划订单ID、fBomID、fPurTypeCode采购类型编码、fWOrderTypeID/fWoTypeID生产类型、fWoSrcType来源类型、fProdCode/fProdName/fProdDesc物料信息、fSalesOrderNo/fSalesSeqNo销售订单关联、fQty数量、fIsPlanConfirmed/fPlanConfirmerID/fPlanConfirmDate计划确认三件套、fIsConfirm完工确认、fWorkShop车间、fStatusCode/fCloseCode状态/结案代码。

**T_PUD_OutsourcingOrder_Item（委外发料明细，主键fOutsourcingItemID）**：fPoBillID/fPoItemID订单关联、fCProdID/fItemProdID物料ID、fUnitCode单位、fPickQty/fBasePickQty应发数量、fLocID/fLocationID发料仓库/仓位、fSendItemDate计划发料日期、fStockQty/fBaseStockQty已领数量、fBomPQty/fBomCQty/fStdQty标准用量与标准数量、fBackFlushQty/fBaseBackFlushQty倒冲数量、fConsumeQty/fLossQty/fScrapQty/fPatchQty/fRetQty消耗/损耗/报废/补料/退料数量（均有基本单位对应字段）、fIsBackFlush倒冲标记、fWOrderID关联生产工单、fBatchNo批号、fCloseCode/fClose/fCloseID/fCloseNa/fCloseDate结案五件套、fRemark备注。字段总数194个属性中约40个为`[SugarColumn(IsIgnore = true)]`不落库的描述性字段（如fProdCode/fProdName/fLocCode/fLocName等运行时联查回填字段）。
