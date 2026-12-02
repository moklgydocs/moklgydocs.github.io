# 领料退料申请 · 开发实现册

INV022_InvIssReq ｜ INV025_InvRetReq

> 库存链v4.0重写至此收尾（申请询价核价→……→领料退料申请，四组全部完成）。

![库存模块功能菜单](../../ERP模块菜单图片/库存模块.png)

![库存模块业务流程图](../../流程图/库存模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《领料退料申请 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 INV022领料申请单

主表实体`InvIssReqMst`（`Business\INV\INV022_InvIssReq\INV022_InvIssReq.Model\InvIssReqMst.cs`，真实表`T_InvD_IssueReq_Master`）——**这个Model文件夹里的类本身就是落库实体，不是DTO**，本模块在`ZURU_ERP.Base.BusinessModel`下没有另外声明一套实体，与此前遇到的"多份候选实体"情况不同，这是唯一权威来源。

明细实体`InvIssReqItem`（同目录，共53字段），核心落库字段：`fProdID`/`fRefUID`/`fSalesOrderID`/`fSalesSeqNo`/`fRefCode`/`fQty`/`fBaseQty`/`fUnitCode`/`fBaseUnitCode`/`fUnitQty`/`fBaseUnitQty`/`fWOrderID`/`fWOrderSeqNo`；`fCurrInvNum`（当前库存数量）不落库，是`CommonQuery`（L835-848）现查现填的展示字段。

关联留痕表`T_InvD_IssueReq_AutoDoc`：记录本单反向拆出去的PPM049生产领料申请单号（`fPPIssReqID`/`fPPIssReqNo`），字段全部是留痕用途，不是执行层交易表。

### 1.2 INV025非生产退料申请单

主表实体`InvRetReq`（`ZURU_ERP.Base\ZURU_ERP.Base.BusinessModel\INV\INV025\InvRetReq.cs`，真实表`T_InvD_RetReq_Master`）。明细实体`InvRetReqItem`（同目录，共44字段），核心落库字段：`fProdID`/`fRefUID`/`fRefCode`/`fSalesOrderID`/`fSalesSeqNo`/`fWOrderID`/`fWOrderSeqNo`（明细级，比主表`fWOrderID`更细）/`fQty`/`fBaseQty`/`fBukrsD`（明细自己的公司代码，支撑跨公司/跨工厂自动拆单）。

两张单据都没有专属的事务/库存表——它们本身"不落地"任何库存变动，账实变动落在INV001/INV002已有的`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`共享表上（见《其他收发与报废》册第九章事实库条目）。

## 2 生命周期与源码深读

### 2.1 INV022的Add——即时甄别生产用料并反向拆单

```
INV022_InvIssReqBusiness.cs L54-86 Add(entity)
```

【伪代码提炼，逐字源码见L54-86】
```
Add(entity)
  checkVal = 系统参数["IsAutoGenPPReqInInvReq"]
  若 checkVal:
    ppm049Items = Picking(entity)   // 从生产工单待发料清单里挑出能匹配的行
    若 ppm049Items 非空:
      按 fRefCode 分组 → 逐组构造 PPM049_WOCnsmpReqDTO → ModuleLoader.LoadBusinessModule("PPM049_WOCnsmpReq","Add",...)
      任意一组失败 → 整体失败返回
  result = _businessBase.Add(entity)   // 本单（可能已被扣减部分明细）正式落库
  UpdatePPM049HandleAsync(...)         // 回写新生成PPM049单据的来源单号/ID
  若成功且拆出了单据 → msg提示"自动生成生产领料申请：XXX 请分别处理！"
  返回 result
```

关键判断逻辑在`Picking`方法（L220-318）逐字保留：匹配条件（L253-261）为`fPlantID`+`fCProdID`+`fRefUID`+`fSalesOrderID`+`fSalesSeqNo`+`fRefCode`全部相同，按`fSendItemDate`升序逐行扣减，`item.fBaseQty`被直接`-=`扣减（L289），本单明细数量被真实改小；若扣到0且原本是新增行则整行移除（L301-311），若是编辑中的既有行则标记删除（L310）。

### 2.2 INV022的Audit——手动开事务、自己编排三段联动

```
INV022_InvIssReqBusiness.cs L449-535 [CusNoTrans] Audit(entity)
```

注意方法上方**第449行的`[CusAction(nameof(AuditAop))]`是被注释掉的**，改用`[CusNoTrans]`——即该方法明确放弃框架默认的AOP切面挂载与事务包装，自己在方法体里手写`BeginTranAsync`/`CommitTranAsync`/`RollbackTranAsync`（L467/522/526）。

【伪代码提炼，逐字源码见L451-535】
```
Audit(entity)
  ppmresult = CheckAndOperateWOCnsmpReq(entity)   // 见下方
  开启事务
  auditresult = _businessBase.Audit(entity)
  若失败 → 直接返回（事务未提交，隐式回滚—依赖外层框架处理，本方法体内无显式RollbackTranAsync分支）
  fConVal = 系统参数["IsReqAutoGenInvDoc"]
  若 fConVal 不是 "1" 或 "true":
    提交事务   // 注意：Audit动作在这一步已经落库生效
    返回"系统参数未配置：IsReqAutoGenInvDoc"（视为失败，但数据已提交）
  若 InvIssReqItem 不存在该单据的明细行:
    提交事务
    返回"未找到关联生产领料单"（错误提示文案与真实原因——查不到本单明细——不完全对应）
  transResult = TransferPurReceive(entity)   // 生成INV002其他出库单
  提交事务
  返回汇总结果
  catch任意异常 → 回滚事务
```

`CheckAndOperateWOCnsmpReq`（L541-610）是本文件内部私有方法，逐字与`AuditAop.cs`里的同名私有方法（L90-145）几乎重复——后者因为`AuditAop`这个AOP类整体已经不再挂载（特性被注释），成为孤儿代码，只是文件还留着。这套逻辑本身做的事：查`T_InvD_IssueReq_AutoDoc`关联的PPM049生产领料申请单，凡是还在"录入"状态的，尝试自动`Submit`+`Audit`它们，任一失败只记录结果、不阻断本单继续审核。

### 2.3 INV022的TransferPurReceive/GenerateOtherIssue——Picking取货生成执行单

```
INV022_InvIssReqBusiness.cs L909-1025
```

`TransferPurReceive`（L909-938）取本单主表+明细→`GenerateOtherIssue`（L940-1025）组装`INV002_OtherIssueDTO`：主表字段硬编码`fCntSourceType="REQ"`、`fTrType="ISS-OTH"`、`fPickingRules="FIFO"`、`fOthOrd`/`fOthOrdID`回填本单单号/ID（L950-985）；明细不是自己拼，而是调用INV002业务对象的`DoAction("Picking", pickingDto)`（L1003）按FIFO规则取一份预填好的出库明细（`List<T_InvD_DocItem_Inv>`），再调用`_recBiz.Add(otherIssueEntity)`（L929）正式落库这张INV002草稿。

### 2.4 INV025的Add——多工厂自动拆单

```
INV025_InvRetReqBusiness.cs L42-100 Add(entity)
```

【伪代码提炼，逐字源码见L42-100】
```
Add(entity)
  splitResult = SplitAddHandle.Split(entity)   // 按fPlantID分组
  若失败 → 返回
  dtos = splitResult.response
  若 dtos.Count == 1:
    result = _businessBase.Add(dtos[0])   // 无需拆分，走单张单据路径
    返回 result
  否则（多工厂）:
    逐个 dto 调 _businessBase.Add(item)，任一失败即整体失败返回
    SaveLogForMulForms(...)   // 每张单各自记一条操作日志
    msg提示："当前生成N条非生产退料申请XXX,YYY...请分别审核！"
```

`SplitAddHandle.Split`→`ProcessDepartments`（`Handle\SplitAddHandle.cs` L63-138）按`fPlantID`分组（L72-76），逐组查部门信息、补齐`fBukrs`/`fPlantID`，`fSeqNo`按组内顺序重新编号（L119-121/L130-131）——即拆单后每张单据的明细行号是重新排的，不是原单据行号的子集。

### 2.5 INV025的Audit/TransferOrder——手工建明细生成执行单

```
INV025_InvRetReqBusiness.cs L182-219
```

【伪代码提炼，逐字源码见L182-219】
```
Audit(entity)
  result = _businessBase.Audit(entity)
  若失败 → 返回
  返回 TransferOrder(entity)

TransferOrder(entity)
  reqAutoGenInvDoc = 查T_Sys_Config表 WHERE fConfCode = "IsReqAutoGenInvDoc"
  若查不到该配置行 → 直接返回成功（静默，不生成任何执行单，也不提示）
  GeDBEntityHandler(db, entity).GeDBEntity()   // 补全entity的库存数据
  若 fContVal == "1" 或 "true":
    result = GenerateOtherInboundInvHandler(db, entity).GenerateOtherInboundInv()
  返回 result
```

`GenerateOtherInboundInv`（`Handle\GenerateOtherInboundInvHandler.cs` L44-112）：`InvRetReqDto.Mst.Adapt<INV001_OtherReceipt>()`（L49）整表映射后覆盖`fCntSourceType="REQ"`、`fTrType="RCT-OTH"`、`fOthOrd`/`fOthOrdID`（L50-68），明细走`HandleReturnData`（L115-243）**逐字段手工查库拼装**（物料名称/描述/品牌/版本/项目名/单位换算精度全部现查），不经过INV001的任何"取货"类DoAction，与INV022走`Picking`完全是两条不同的实现路径。生成成功后回写`InvRetReqDto.Mst.fDocNo`（L86），并把生成的执行单明细的`fTrScrQtq`/`fTrQtq`汇总回填到申请单明细的`fSelStockQty`/`fBaseSelStockQty`（L94-100）——这是"申请单选单数"字段的真实来源，由执行层生成后倒填回申请层，不是申请单自己算的。

## 3 转单机制

| 上游 | 下游 | 触发时机 | 转单方式 | 关键字段映射 |
|------|------|----------|----------|--------------|
| INV022领料申请单 | INV002其他出库单 | Audit联动（非手工选单） | 调INV002业务对象的`DoAction("Picking",...)`取货+`Add(...)` | `fOthOrd`=申请单号，`fOthOrdID`=申请单ID，`fCntSourceType="REQ"`，`fTrType="ISS-OTH"` |
| INV022领料申请单（部分明细） | PPM049生产领料申请单 | Add/Update联动（配置开关`IsAutoGenPPReqInInvReq`） | `ModuleLoader.LoadBusinessModule("PPM049_WOCnsmpReq","Add",...)`进程内调用 | `fSourceNo`/`fSourceID`回写关联本单ID/单号 |
| INV025非生产退料申请单 | INV001其他入库单 | Audit联动（非手工选单） | `GenerateOtherInboundInvHandler`手工建明细+`Add(...)` | `fOthOrd`=申请单号，`fOthOrdID`=申请单ID，`fCntSourceType="REQ"`，`fTrType="RCT-OTH"` |

两条转单都不是《其他收发与报废》册里描述的"选单不落库"式转单（那是站在INV001/INV002的执行层视角，理论上也支持人工在执行层反向选申请单的行），本组从申请层视角看到的是**审核即自动推送**，两个视角描述的是同一机制的两端，不矛盾。

## 4 审核联动全景

| 单据 | 审核触发的联动 | 启停状态 |
|------|----------------|----------|
| INV022 | 自动完结关联PPM049生产领料申请单（未审核则尝试Submit+Audit） | 活跃，失败不阻断主流程 |
| INV022 | 检查`IsReqAutoGenInvDoc`并生成INV002其他出库单 | 活跃，未配置时审核已生效但返回失败提示（见2.2） |
| INV022 | `AuditAop.cs`的`Before`/`Before_WaitToEnable`/`After` | **死代码**——挂载特性被注释，永不触发 |
| INV025 | 检查`IsReqAutoGenInvDoc`并生成INV001其他入库单 | 活跃，配置行不存在时静默跳过 |
| INV025 | `GenerateOtherOutboundInvHandler` | **死代码**——全模块无任何调用点 |

## 5 Controller与DoAction端点表

**INV022_InvIssReqController**（`api/ERP/INV022_InvIssReq/[action]`）：

| 端点 | 说明 |
|------|------|
| GetStockInvQty | 查询实时库存数量，POST，内部调`StockCommon.GetInvIssQty` |
| GetProjectDataSource | 转发`business.DoAction("GetProjectDataSource", dto)` |
| GetProdDataSource | 转发`business.DoAction("GetProdDataSource", dto)` |

Business层`DoAction(action, o)`（L894-907）：`"GetProjectDataSource"`按系统参数`IfProjFiltdbyBukrs`决定是否给项目下拉框补齐公司/工厂信息；`"GetProdDataSource"`给物料下拉框按`fIsNoCost`/`fIsVendBad`/`fIsDefect`/`fIsOutMake`标记清空仓位信息（这些标记位的物料不允许指定具体仓位）。

**INV025_InvRetReqController**（`api/ERP/INV025_InvRetReq/[action]`）：无自定义端点，纯标准CRUD（`InitController<INV025_InvRetReqDTO>`基类默认路由），`DoAction`未被覆写。

## 6 二开指南

**扩展点**：
- 若要新增"从非生产领料单反查生产领料单"的报表，直接查`T_InvD_IssueReq_AutoDoc`即可，不需要反查INV002执行单。
- 若要调整"生产用料自动甄别"的匹配条件，改`GetPPM049DetailAsync`（L325-358）里的SQL拼接条件，注意它用临时表`#TempXXX`做join，改动时要保证临时表结构与查询条件同步改。

**开发约束（铁律）**：
1. **不要假设INV022和INV025共用同一套"审核生成执行单"代码**——两者在`Audit`/`TransferOrder`里各自独立实现，改一个不会影响另一个，也不能指望改一处就同时修好两处的同类问题。
2. **改`IsReqAutoGenInvDoc`相关逻辑时，必须同时看两张单据的判断分支**——INV022判断的是字符串配置值，INV025判断的是配置行是否存在，语义不对等，合并逻辑前要先统一判断方式。
3. **不要在`AuditAop.cs`里加新逻辑**——它的挂载特性已被注释，加了也不会生效，正确位置是主`Audit`方法里的`CheckAndOperateWOCnsmpReq`。
4. **不要直接调用`GenerateOtherOutboundInvHandler`当作"已验证可用"的现成组件**——它从未被实际执行路径调用过，直接启用前必须补充测试，不能假设它和`GenerateOtherInboundInvHandler`一样成熟。

## 7 技术风险

- **INV022的Audit方法用`[CusNoTrans]`+手写事务**：绕过了框架默认的AOP事务包装，任何未来重构如果误加回`[CusAction(nameof(AuditAop))]`特性，会导致事务被两层包装，需要特别小心。
- **"审核已提交但返回失败"的语义陷阱**（2.2节）：调用方如果只看`result.success`字段判断是否要重试，会对已经生效的审核动作重复处理，需要调用方额外理解这个特殊的失败语义。
- **`SplitAddHandle`拆单后的行号重排**：如果上游（如导入/批量操作）依赖原始行号做后续关联，拆单后的新行号会与原始提交时的行号不一致，需要用返回的`fRetReqDoc`重新定位，不能沿用旧行号。
- **孤儿代码维护成本**：`AuditAop.cs`的私有方法`CheckAndOperateWOCnsmpReq`与主文件同名方法逐行重复，未来如果只改了一处忘了改另一处，会造成"文档描述的逻辑"和"实际生效的逻辑"再次分裂，建议直接删除`AuditAop.cs`里失效的那份。

## 8 跨模块影响点

- 本组两张单据是《其他收发与报废》册（INV001/INV002/INV019）的直接上游，那本书里"INV001↔INV025、INV002↔INV022存在耦合"的结论，具体落地代码就是本册2.3/2.5节的`TransferPurReceive`/`TransferOrder`方法。
- INV022的反向拆单机制（4.2节）与生产模块的PPM049生产领料申请单直接联动，属于库存模块反向影响生产模块单据的少数机制之一，二开涉及生产领料相关字段时要考虑这条反向链路。
- 两张单据自身都不触碰暂估/应付/应收，财务影响完全由下游INV001/INV002的执行动作承载（见《其他收发与报废》册"已知缺口"条目）。

## 附录 实体速查表

**InvIssReqMst（T_InvD_IssueReq_Master）**：fIssReqID / fPlantID / fPlantCode(IsIgnore) / fPlantName(IsIgnore) / fBukrs / fBukName(IsIgnore) / fIssReqNo / fDate / fDepartID / fDepartCode(IsIgnore) / fDepartName(IsIgnore) / fReqstnrID / fReqstnrName / fWOrderID / fWOrderNo(IsIgnore) / fWOrderSeqNo / fRemark / fStatusCode / fStatus / fCommitCode / fCommit / fCloseCode / fClose / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate / fApproverID / fApprover / fAppDate / fCommitID / fCommitNa / fCommitDate / fCloseID / fCloseNa / fCloseDate / fDocNo

**InvRetReq（T_InvD_RetReq_Master）**：fRetReqID / fPlantID / fPlantCode(IsIgnore) / fPlantName(IsIgnore) / fBukrs / fBukName(IsIgnore) / fRetReqDoc / fDate / fDepartID / fDepartCode(IsIgnore) / fDepartName(IsIgnore) / fReqstnrID / fReqstnrName / fWOrderID / fRemark / fCommitCode / fCommit / fStatusCode / fStatus / fCloseCode / fClose / fCreatorID / fCreator / fCDate / fModifierID / fModifier / fModiDate / fCommitID / fCommitNa / fCommitDate / fApproverID / fApprover / fAppDate / fCloseID / fCloseNa / fCloseDate / fDocNo
