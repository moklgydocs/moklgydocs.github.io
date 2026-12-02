# 生产检验单与设备验收 · 开发实现册

QMM010_OrderProdQc ｜ QMM040_EARQc

> 质量链v4.0重写至此收尾。

![品质管理模块功能菜单](../../ERP模块菜单图片/品质管理模块.png)

> 流程图目录下未找到品质管理模块专属流程图文件，本册不内嵌流程图。

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《生产检验单与设备验收 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 QMM010产品检验单

- 主表：`OrderProdQc` → `T_PPD_Work_OrderQC_Master`
- 明细：`OrderProdQcItem` → `T_PPD_Work_OrderQC_Item`

| 字段 | 类型 | 落库/IsIgnore | 说明 |
|------|------|---------------|------|
| fWoQcID | int? | 落库，主键自增 | 检验单ID |
| fSourceType | string? | 落库 | WORC/POAO |
| fSourceNo/fSourceSeqID/fSourceSeqNo | string?/int?/int? | 落库 | 上游单据号/行ID/行号 |
| fQcCode | string? | 落库 | 检验方案编号，可为空 |
| fPassQty/fNotPassQty | decimal? | 落库 | 合格数/不合格数 |
| fIsAutoGen | bool? | 落库 | 是否自动生成 |
| fSampStdID | int? | 落库（Required） | 抽样标准外键，主数据表不在本组范围 |
| fProdCode/fProdName/fPlantCode/fPlantName等 | string? | **IsIgnore** | 关联查询展示字段 |

明细`OrderProdQcItem`关键落库字段：`fQCKItemID/fQCKItemCode/fQCKItemName`（检验项目快照）、`fUpperLimitQty/fLowerLimitQty/fTargetQty`（定量上下限/目标值）、`fUpperLimitID/fLowerLimitID/fTargetID`（定性对应的辅助资料ID）、`fTestValue/fTestValueID/fTestValueOtherID`（实测值）、`fResult`（判定结果）。`fAnalysisMethodCode`/`fAnalysisMethod`/`fQCMethodCode`/`fQCMethod`/`fTestValueIDDesc`/`fTestValueOtherDesc`均为`[SugarColumn(IsIgnore = true)]`展示字段。

### 1.2 QMM040设备验收单

- 主表：`EARQcMst` → `T_PPD_Work_EAR_Master`
- 明细：`EARQcItem`（字段结构与`OrderProdQcItem`高度对称，不重复列出）

| 字段 | 类型 | 落库/IsIgnore | 说明 |
|------|------|---------------|------|
| fWoEARID | int? | 落库，主键自增 | 设备验收单ID |
| fEARSourceType | string? | 落库 | "1"采购验收/"2"在建项目 |
| fRefCode | string? | 落库 | 项目编号，在建项目场景用于反查资产卡片 |
| fCreatedCardNum | decimal? | 落库 | 已转卡片数量累计 |
| fQcCode | string? | 落库（Required） | 检验方案编号 |
| fCommitCode | int? | 落库 | 提交状态代码，与fStatusCode并存 |
| fProdCode/fProdName/fChartNo等 | string? | **IsIgnore** | 展示字段 |

### 1.3 关联的固定资产实体（AAM模块，本组只用到，不展开）

`AAM009_AssetCard`（表未在本组范围内确认真实表名，代码里直接用实体类操作）关键被本组写入的字段：`fQty`（数量）、`fAddReduceID`（增减方式，Audit时硬编码为8）、`fOrgVal`/`fOrgTrVal`（原值/原币原值）、`fDepreStartDate`（折旧起始日）、`fCardSrcType`（卡片来源类型，硬编码为"2"）、`fFaSrcID`/`fWoEARID`/`fWoEARNo`（回填验收单来源）、`fIsDepFlag`（是否已提折旧，硬编码为false）、`fCurrCode`/`fCurrRate`（币别/汇率，汇率硬编码为1）。

## 2 生命周期与源码深读

### 2.1 QMM010核心方法（`QMM010_OrderProdQcBusiness.cs`）

**Add（L68-85）**：`[CusAction(nameof(AddAop))]`挂载生效。业务逻辑很薄：调基类Add后，若`fIsAutoGen==false`（人工新增），原生SQL回写`T_PPD_Work_OrderQC_Master.fDate=fCDate`（把检验时间等同录入时间）。

```
【伪代码提炼，逐字源码见L68-85】
Add(entity)
  result ← _businessBase.Add(entity)
  若 result.success 且 entity.fIsAutoGen==false
    UPDATE T_PPD_Work_OrderQC_Master SET fDate=fCDate WHERE fWoQcID=...
  返回 result
```

**Audit（L127-215，`[CusAction(nameof(AuditAop))]`）**：审核基类Audit成功后，若`fOrderAffirm`为空或非0（即不是"已确认"状态？此判断条件本身未见对`fOrderAffirm==0`语义的注释说明，如实照抄条件，不臆测业务含义），且`fNotPassQtyBack==true`（不合格数需要反写），按`fPassQty`/`fNotPassQty`组合分三支：

```
【伪代码提炼，逐字源码见L137-183】
Audit(entity)
  result ← _businessBase.Audit(entity)
  若 result.success 且 (fOrderAffirm为空 或 fOrderAffirm!=0)
    若 fNotPassQtyBack==true
      若 fSourceType=="WORC"
        取上游PPM011完工入库DTO（GetPPM011DTO）
        (fPassQty,fNotPassQty) 匹配:
          (>0, 0)   → UpdateInventoryItem(合格, fRCType=1)
          (0,  >0)  → UpdateInventoryItem(不合格, fRCType=2)
          (>0, >0)  → 合格行更新 + 新增CreateRejectInventoryItem不合格行
        ModuleLoader.LoadBusinessModule("PPM011_WOGoodsReceipt","Update",...)  // 回写完工入库单
      否则若 fSourceType=="POAO"
        原生SQL：UPDATE T_PUD_Arrive_Order_Item SET fWoQcNo=,fIsQcApproved=1,fQCAprvDate=,fNoteligQty=,fEligQty= WHERE fPArvItemID=
        原生SQL：UPDATE 采购订单明细 fAccumArrvNum -= fNotPassQty  // 不合格部分从累计到货数里扣掉
    若 fSourceType=="POAO" 且 entity.ArriveOrderDTO 不为空
      同步调用 PUM008 的 Audit()  // 联动审核上游到货单
    若 fIsAutoGen==true 且 fDate为空
      原生SQL：UPDATE T_PPD_Work_OrderQC_Master SET fDate=fModiDate,fQcUserID=  // 补写自动生成单据的检验时间/检验人
```

**关键业务翻译**：不合格数量会从采购订单明细的`fAccumArrvNum`（累计到货数）里**倒扣回去**——这意味着"到货"和"到货且合格"在这套累计口径下是同一个字段，验收判定为不合格的部分会被系统认为"实际上没有真正到货"，而不是"到货了但要退"。这与库存链已验证的"回写必须可逆"范式一致：Audit时扣减，UnAudit时（L466-468）原样加回。

**UnAudit（L380-475，无`[CusAction]`特性但有`[CusTrans]`标注事务边界）**：反审核前置校验，`fSourceType=="WORC"`时若上游完工入库单已审核（`fStatusCode==20`）硬拦截；`fSourceType=="POAO"`时依次校验累计转单数>0、已生成退货单、到货数超发三项，全部通过后才把之前扣减的`fAccumArrvNum`加回并清空到货单行的检验相关字段。

**DoAction("GetQualityScheme")（L629-716）**：见册A 2.1，核心SQL：

```csharp
// 逐字摘录，L639-642（fQcCode为空时取全局默认方案）
var data = _businessBase.OperateServices.Db.Queryable<QMM020_QualitySchemeItems>().With(SqlWith.NoLock)
    .InnerJoin<QMM020_QualityScheme.QMM020_QualityScheme>((x, y) => x.fQcID == y.fQcID).With(SqlWith.NoLock)
    .Where((x, y) => x.fIsUse == true && y.fIsDefault == true)
    .ToList();
```

按`fQcCode`有值时的分支（L647-650）把`y.fIsDefault==true`换成`y.fQcCode == model.Mst.fQcCode`，其余取单位换算、分析方法辅助资料的逻辑完全一致。

**Post/UnPost/Close/UnClose/Enable/UnEnable/Import/Export（L483-594）**：全部直通`_businessBase`对应方法，没有任何自定义逻辑，且这几个方法**没有**`[CusAction]`特性——不是"被注释掉的死代码"，是**从未被单独实现过的标准直通样板**，与生产链已记录的"从未实现的空白样板"死代码第四形态是同一类现象，只是这里连覆写都没做，直接调基类默认行为。

### 2.2 QMM040核心方法（`QMM040_EARQcBusiness.cs`）

**Audit（L90-154）**：审核成功后按`fEARSourceType`分两支：

```
【伪代码提炼，逐字源码见L95-151】
Audit(entity)
  result ← _businessBase.Audit(entity)
  若 result.success 且 (fOrderAffirm为空 或 !=0)
    若 fEARSourceType=="2"  // 在建项目
      按fRefCode找已存在的资产卡片AAM009_AssetCard（联T_Pub_Project）
      若找到: fQty=、fAddReduceID=8、fOrgVal=fOrgTrVal=SUM(V_AAM_AccessEquip.fInvAmt WHERE fRefCode=)、
              fDepreStartDate=今天、fCardSrcType="2"、fWoEARID=、fWoEARNo=、fIsDepFlag=false、fCurrRate=1
      Updateable(fCard).ExecuteCommandAsync()  // 直接覆盖更新，不新建
    否则若 fEARSourceType=="1"  // 采购验收
      若 fNotPassQtyBack==true: 原生SQL回写到货单行 + 扣减采购订单fAccumArrvNum（与QMM010 POAO分支逐字同构）
      若 ArriveOrderDTO 不为空: 同步调用PUM008.Audit()
      查系统参数 AutoAACARD=="2" 且启用 → 若真，调用 GenAssetCard(fWoEARID)  // 自动新建资产卡片
```

**关键业务翻译**：`fAddReduceID=8`是硬编码的资产增减方式代码，本组代码范围内没有找到这个枚举值的中文含义定义，如实标注为"具体业务含义需查AAM资产模块的枚举定义，本册不越权展开"。

**UnAudit（L162-226）**：`fEARSourceType=="1"`时，先查是否已存在关联资产卡片（`fWoEARID`匹配），存在则**硬拦截**"已生成资产卡片,不可反审核!"（真正的后端拦截，不是权限位）；其余校验（累计转单数、退货单、到货超发）与QMM010一致。**`fEARSourceType=="2"`分支在UnAudit方法体内完全没有出现**——也就是说，在建项目来源的设备验收单反审核，后端代码层面**没有任何限制**，唯一的限制是`CommonQuery`（L349-356）里把`right.BaseRight.fUnAudit`置0隐藏前端按钮。这是范式5"前端权限位vs后端硬拦截"在本组的一个新实例：**同一张单据，一条来源类型走硬拦截，另一条来源类型只有权限位**，不能用"这张单据反审核受限"一句话笼统概括。

**GenAssetCard（L675-694）**：调用存储过程`AAM_AssetCard_Add`，方法注释原文"产品确认,考虑到可能需要一次生成上百个资产卡片,改成不调用平台方法"——即明确为性能考虑绕开了框架通用的单据下推机制，直接走存储过程批量处理。

## 3 转单机制

### 3.1 PUM008采购到货单 → QMM010/QMM040（自动生成，隐藏在共享存储过程内）

`PUM008_ArriveOrderBusiness.cs`审核到货单时（约L3400-3470区域），先按物料的`fQcKindCode`（来自`T_Pub_Prod_Quality`）过滤出非免检行，组装`ProdQcRequest`列表，调用：

```csharp
// 逐字摘录，L3456
result = await qcCommon.AddOrderProdQc(qcRequests, false, 1);
```

第三个参数`fEARQc=1`。对照另一个调用点`PPM011_WOGoodsReceiptBusiness.cs`（L3010）：

```csharp
result = await qcCommon.AddOrderProdQc(qcRequests, false);  // fEARQc用默认值0
```

两处调用的差异只有这一个整数参数。`AddOrderProdQc`内部（`OrderProdQcCommon.cs`L30-55）把`fEARQc`作为SQL参数传给存储过程`Qmm_Pub_AddProdQc`，该存储过程是纯SQL对象，**不在本次C#代码审查范围内，本册无法展开其内部路由逻辑**——只能确认这一个事实：PUM008侧统一传1、PPM011侧统一传0，且QMM040的Audit方法确实处理`fEARSourceType=="1"`（对应PUM008来源）的验收单，两者存在关联但确切的"存储过程内部怎么决定生成QMM010还是QMM040记录"，需要后续拿到SQL脚本才能补全，如实标注这是本册的知识边界，不臆测。

**转单字段映射**（`ProdQcRequest`，L3420-3446）：`fCheckQty=到货单fQty-fWastNum`、`fProdID/fRefUID/fRefCode/fUnitCode`直接取到货单行、`fVdrID`取到货单主表（委外场景传供应商ID，否则0）、`fSourceType="POAO"`、`fSourceID/fSourceNo/fSourceSeqID/fSourceSeqNo`分别取到货单ID/单号/行ID/行号、`fPoItemID`取采购订单行ID、`fLocAddress`反查采购订单行的收货地址、`fDiscPhase="InMaterial"`（发现阶段硬编码为"物料阶段"）。

### 3.2 BDM042在建项目 → QMM040（fEARSourceType="2"，显式DoAction）

`BDM042_ProjectBaseBusiness.cs`的`CreateEARQc`方法（L510-611）：

```
【伪代码提炼，逐字源码见L510-611】
CreateEARQc(entity)
  校验：AAM009_AssetCard按fCardID查，若fWoEARNo已有值 → 拦截"项目对应的资产卡片已经完成验收"
  构造EARQcMst：fBukrs/fRefCode/fSourceNo=fRefCode/fEARSourceType="2"/fDiscPhase="InMaterial"/fEARType=3/fIsAutoGen=true
    fCounterSignatoryID/Name 取entity.fDesignOwner对应员工信息
  取全局默认检验方案（QMM020_QualitySchemeItems inner join QMM020_QualityScheme, fIsUse=true且fIsDefault=true）
    → 整批复制为EARQcItem，回填fQcCode=方案编号
  调用QMM040业务层Add(dto)
```

**与QMM010自动生成的关键差异**：`CreateEARQc`在生成时**就直接把默认检验方案的项目复制进了明细**（L554-570），不像PUM008生成QMM010时留空`fQcCode`等用户后续调用`GetQualityScheme`——这是同一套"取检验方案"逻辑在两处被分别复制了一份几乎相同的代码（BDM042里L555-570与QMM010/QMM040各自DoAction里的取方案逻辑逐字接近），属于"表面统一的机制多处独立实现"，不是共享方法调用。

## 4 审核联动全景

| 触发方 | 动作 | 联动效果 | 启停状态 |
|--------|------|----------|----------|
| QMM010.Audit（fSourceType=WORC） | 回写完工入库单明细 | 合格/不合格分流更新PPM011明细行，通过`ModuleLoader.LoadBusinessModule`调用 | 活跃 |
| QMM010.Audit（fSourceType=POAO） | 回写到货单+采购订单 | 原生SQL更新`fIsQcApproved`/`fEligQty`/`fNoteligQty`，扣减`fAccumArrvNum` | 活跃 |
| QMM010.Audit（fSourceType=POAO） | 联动审核上游到货单 | `entity.ArriveOrderDTO`不为空时同步调用PUM008.Audit() | 活跃 |
| QMM040.Audit（fEARSourceType=2） | 覆盖更新已有资产卡片 | 直接`Updateable`，不新建 | 活跃 |
| QMM040.Audit（fEARSourceType=1） | 按配置自动新建资产卡片 | 系统参数`AutoAACARD=="2"`时触发，否则需人工点"生成资产卡片" | 活跃（受配置开关） |
| BDM042.CreateEARQc | 生成QMM040验收单 | 显式DoAction触发，非自动挂钩在项目审核流程上（本组代码范围内未发现自动调用点，如实标注为"手动触发的可用动作"） | 活跃 |

## 5 Controller与DoAction端点表

**QMM010_OrderProdQcController**：`GetQualityScheme`（POST，DoAction路由）、`CollectDrawing`（POST，DoAction"AcquireDrawings"，采集图纸文件到本地检验图纸库）。标准CRUD端点由`InitController<QMM010_OrderProdQcDTO>`基类统一提供，不在本控制器单独声明。

**QMM040_EARQcController**：本组读取范围内未见独立Controller文件列出的自定义端点方法（`DoAction`分发的`GetQualityScheme`/`AcquireDrawings`/`GenAssetCard`三个动作字符串，均通过基类通用的DoAction路由承接，不需要单独的Controller方法）。

## 6 二开指南

**扩展点清单**：
- `GetQualityScheme`的方案匹配逻辑（`fQcCode`精确匹配或全局默认）如需支持"按物料类型/供应商匹配方案"这类更细粒度的规则，需要同时改QMM010和QMM040两处几乎相同的实现（代码未共享，改一处不会影响另一处）。
- `AutoAACARD`配置目前只有字符串值`"2"`触发自动建卡的具体记录，其余取值（如"1"）的含义未在本组代码范围内出现，二开前需要先在系统管理模块确认这个配置项的完整取值枚举。

**开发约束（铁律）**：
- 修改QMM010/QMM040任一处的检验方案取值逻辑（`GetQualityScheme`）时，必须同步检查另一处是否也需要改，两者是独立代码，不会自动同步。
- 涉及`fAccumArrvNum`回写的任何改动，必须同时检查Audit（扣减）和UnAudit（加回）两个方向，保持"回写必须可逆"。
- `Qmm_Pub_AddProdQc`存储过程的`fEARQc`参数含义只能通过SQL脚本确认，禁止凭C#调用点的猜测直接改动调用参数值。

## 7 技术风险

- **字符串插值拼SQL（与QMM030同一模式，第二次出现）**：QMM010的`Delete`（L118/L122）、`Audit`（L178/L180）、`UnAudit`（L467/L469）、QMM040的`Delete`（L80）、`Audit`（L130/L132）、`UnAudit`（L218/L220）全部使用`$"UPDATE ... WHERE xxx={entity.Mst.fWoQcID}"`这类字符串插值拼接原生SQL，虽然拼接的值多为内部生成的数值型ID/数量（不是直接的用户自由文本输入），风险低于QMM030那处直接拼用户输入字符串的场景，但仍属于非参数化查询的**架构性惯例**，不是QMM030一处孤例，建议作为技术债统一排查修复。
- **AAM资产写入无事务边界可见性**：`QMM040_EARQcBusiness.Audit`直接调用`Updateable(fCard).ExecuteCommandAsync()`更新资产卡片，方法本身未见显式事务包裹（依赖外层调用栈的事务范围），若这一步失败，前面已经执行的采购到货单回写SQL是否会一起回滚，取决于外层`[CusAction]`切面/框架事务机制，本组代码层面无法确认，建议在实际运行环境里针对性验证。
- **存储过程内部逻辑不可见**：`Qmm_Pub_AddProdQc`、`AAM_AssetCard_Add`两个存储过程是本组两个最核心的联动落地点，但都是SQL对象，C#代码只能看到调用参数，无法审查内部实现是否有额外的隐藏分支或校验，是本册的知识边界。

## 8 跨模块影响点

- **→ 采购链PUM008/PUM004**：QMM010/QMM040审核会直接原生SQL修改采购到货单明细的`fIsQcApproved`/`fEligQty`/`fNoteligQty`字段和采购订单明细的`fAccumArrvNum`累计字段，二开时改采购链这两张单据的字段结构，必须同步检查本组这几处硬编码的字段名是否还对得上。
- **→ 生产链PPM011**：QMM010的WORC分支直接调用`ModuleLoader.LoadBusinessModule("PPM011_WOGoodsReceipt","Update",...)`修改完工入库单明细，是质量链影响生产链在制品分流的具体落地点。
- **→ 资产模块AAM009**：QMM040是设备/固定资产原值确认的两条路径之一（另一条可能是资产模块自己的直接建卡流程，不在本组范围），本组只从QMM040单向调用AAM009的存储过程/直接更新其实体，AAM模块专册后续重写时需要反向核对这条联动是否完整覆盖了资产模块自己视角下的"资产验收入账"场景。
- **→ 基础数据BDM042**：在建项目转固定资产验收的起点在BDM042，不在QMM040内部，讲解设备验收全貌时必须接上BDM042这一端，不能只从QMM040视角出发讲成"验收单自己决定要不要生成"。

## 附录 实体速查表

### OrderProdQc（T_PPD_Work_OrderQC_Master）落库字段全集

fWoQcID、fWoQcNo、fBukrs、fPlantID、fCheckQty、fProdID、fVersion、fVersionNo、fDate、fQcUserID、fQcCode、fPassQty、fNotPassQty、fApproachID、fDefectTypeID、fDefectDesc、fDiscPhase、fDefectTrack、fIsAutoGen、fSourceType、fSourceNo、fSourceID、fSourceSeqID、fSourceSeqNo、fPoItemID、fWOrderItemID、fRefCode、fRemark、fStatusCode、fClose、fCloseCode、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate、fApproverID、fApprover、fAppDate、fCloseID、fCloseNa、fCloseDate、fBaseUnitQty、fUnitQty、fRouteID、fSampStdID、fAcQty、fSampleQty、fSendUpQty、fWoChkID、fSampleBreakQty、fQtyScrap、fQtyForItem、fBadQty、fAuxCommitQty、fBackQty、fSampleBadQty、fReQty、fReceiptQty、fNotPassQtyBack、fUnitCode、fResult、fBasePassQty、fBatchNo、fOrderAffirm、fAffirmManID、fIsPDF、fIsSTEP、fIsEASM、fFileFromPath、fFileToPath、fFileGetFrq、fSpecPurQty、fLocAddress、fAttachNumber。（IsIgnore展示字段：fPlantCode、fPlantName、fInspectRptDate、fProdCode、fProdName、fProdSpec、fChartNo、fQcUserCode、fQcUserName、fApproach、fApproachName、fDefectType、fDefectTypeName、fDiscPhaseName、fSourceTypeName、fPoBillCode、fPoItemSeqNo、fWOrderNo、fWOrdSeqNo、fPOQty、fAccumArrvNum、fWOQty、fStockQty、fPrdDate、fExpDate、fVdrBatchNo。）

### EARQcMst（T_PPD_Work_EAR_Master）落库字段全集

fWoEARID、fWoEARNo、fBukrs、fEARDate、fProdID、fUnitCode、fVersion、fCheckQty、fRefCode、fEARType、fCounterSignatoryID、fCounterSignatoryName、fQcUserID、fQcCode、fFinalDate、fPassQty、fSpecPurQty、fNotPassQty、fApproachID、fDefectTypeID、fDefectDesc、fDiscPhase、fDefectTrack、fCreatedCardNum、fIsAutoGen、fEARSourceType、fSourceNo、fSourceSeqID、fSourceSeqNo、fPoItemID、fVdrID、fVdrName、fLocAddress、fRemark、fStatusCode、fCloseCode、fOrderAffirm、fAffirmManID、fCreatorID、fCreator、fCDate、fModifierID、fModifier、fModiDate、fApproverID、fApprover、fAppDate、fCloseID、fCloseNa、fCloseDate、fBaseUnitQty、fUnitQty、fRouteID、fSampStdID、fAcQty、fSampleQty、fSendUpQty、fWoChkID、fSampleBreakQty、fQtyScrap、fQtyForItem、fBadQty、fAuxCommitQty、fBackQty、fSampleBadQty、fReQty、fReceiptQty、fNotPassQtyBack、fResult、fIsPDF、fIsSTEP、fIsEASM、fFileFromPath、fFileToPath、fFileGetFrq、fVersionNo、fCommitCode、fAttachNumber、fPlantID。（IsIgnore展示字段：fBukName、fProdCode、fProdName、fProdSpec、fChartNo、fEARTypeName、fQcUserName、fApproachName、fDefectTypeName、fDiscPhaseName、fEARSourceTypeName、fPoBillCode、fPoItemSeqNo、fStatus、fClose、fCollectDrawing。）
