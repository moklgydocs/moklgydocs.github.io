# 模具工单与产品替代 · 开发实现册

PPM033_MouldOrder ｜ PPM034_MWorkOrderBatchDo ｜ PPM012_WorkProdReplace

![生产模块功能菜单](../../ERP模块菜单图片/生产模块.png)

![生产模块业务流程图](../../流程图/生产模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《模具工单与产品替代 · 业务与设计册》与《全局精髓与模块关联册》。

> 生产链v4.0重写至此收尾（不含MPS/MRP前缀的计划类模块，留给未来的计划模块专册）。

## 1 数据实体与表结构

### 1.1 PPM033_MouldOrder（模具投产单主表，`T_PPD_Mould_Order_Master`）

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fMOrderID | 主键 | 落库，自增 |
| fMOrderNo | 模具投产单号 | 落库 |
| fWipID | 工作中心ID | 落库 |
| fBukrs | 公司代码 | 落库 |
| fMoSrcType | 来源类型 | 落库 |
| fMoTypeID | 单据类别（0默认/1转工单） | 落库 |
| fMouldAssNo | 分模表编号 | 落库 |
| fMouldNo | 模具编号 | 落库 |
| fStdManTime/fStdMachTime | 标准人时/标准机时 | 落库 |
| fWorkShop | 生产车间 | 落库 |
| fTBeerQty | 投产啤数 | 落库 |
| fTFshBeerQty | 完成啤数 | 落库 |
| fUnFshBeerQty | 未完成啤数 | `IsIgnore`，不落库，查询时算出 |
| fStartDate/fFinishDate | 开工/完工日期 | 落库 |
| fStatusCode/fCloseCode | 状态码/结案状态码 | 落库 |
| fBukName/fEmpCode/fDepartCode/fDepartName | 公司全称/员工编号/车间编号/车间名称 | `IsIgnore`，展示用 |

明细`PPM033_MouldOrder_Item`通过`[Navigate(NavigateType.OneToMany, nameof(PPM033_MouldOrder_Item.fMOrderID))]`一对多挂在主表下（`PPM033_MouldOrder.cs` L249-250）。

### 1.2 PPM012_WorkProdReplace（物料替代清单主表，`T_PPD_Prod_Replace_Master`）

| 字段 | 含义 | 落库/计算 |
|------|------|-----------|
| fReplaceID | 主键 | 落库，自增，`[IsBillPrimaryKeyIdentifier]` |
| fCProdID | 替代目标物料ID | 落库 |
| fRepPolicy/fRepMethod | 替代策略/替代方式 | 落库 |
| fQty/fRelQty | 需求数量/实际需求数量 | 落库 |
| fBaseQty/fBaseRelQty/fBaseUnitQty/fUnitQty | 基本单位换算的需求量与单位分子分母 | 落库 |
| fUpperOrderID | 上级单据ID（计划订单） | 落库，工单生成时按此匹配 |
| fSalesOrderNo/fSalesSeqNo/fSFOrderNo/fSFSeqNo | 需求穿透字段（订单/预测来源） | 落库 |
| fPlanMode | 计划模式 | 落库 |
| fMRPLockFlag | 锁单标记 | 落库 |
| fIsCancel | 作废标记 | 落库 |
| fStatusCode/fCloseCode | 状态码/结案状态码 | 落库 |
| fProdCode/fProdName/fProdDesc/fProdSpec等 | 物料展示字段 | `IsIgnore`，不落库 |

### 1.3 PPM034_MWorkOrderBatchDo（模具工单批量工具，无独立业务实体）

`PPM034_MWorkOrderBatchDo.cs`/`PPM034_MWorkOrderBatchDoDTO.cs`存在，但标准CRUD方法（见2.3）全部直通`_businessBase`，从未真正被前端用来新增/维护过一条属于自己的记录——它的"实体"更接近框架脚手架要求必须有的占位类型，真实读写的对象始终是`T_PPD_Work_Order`/`T_PPD_Work_Order_Master`/`T_PPD_Work_Issue_Master`等其他模块的表。

## 2 生命周期与源码深读

### 2.1 PPM033.Audit——审核动作跨表批量联动（核心方法，L89-302）

```
Audit(entity)
  currentTime ← 当前时间
  allowLock ← 系统参数AllowLockStock=="1"
  autoLockstock ← 系统参数WissueAprAutoLockstock=="1"
  (workOrderMulti_Items, workOrderMultiMasters, workIssuemasters, workIssueItems)
      ← GetWorkOrderMulti_Item(entity.Mst.fMOrderID, 0)   // 按fMOrderID联表查出挂在本模具投产单下的Multi工单行+领料单

  遍历 workOrderMulti_Items：
    若 item.fIsCancel==true → 报错"PPM013_WorkOrderIsCancel"
    若 item.fIsSuspend==true → 报错"PPM001_Check_Suppend1"
    否则：item.fIsConfirm=true, fConfirmerID/No/Na=当前用户, fConfirmDate=currentTime,
          fStartDate=currentTime, fIsStartFlag=true
  若有报错 → 直接返回失败，不继续

  校验 workIssuemasters 引用的BOM是否失效（InValidBoms）→ 有失效则报错"PPM013_InValidBom"

  遍历 workIssuemasters：
    若明细为空 → 报错"MaterialRequisition_NoValidData"
    否则：item.fAppDate=currentTime, fApproverID/fApprover=当前用户,
          fStatusCode=Approved, fStatus="已审核"
          遍历该领料单明细：若allowLock&&autoLockstock则fIsLockFlag=true
  若有报错 → 返回失败

  校验涉及物料是否都在本公司维护了财务资料（T_Pub_Prod_Final左连接）→ 缺失则报错
  ……（后续代码继续处理其他校验分支）
```

【伪代码提炼，逐字源码见L89-302】真实源码里`fMOrderID`是唯一的驱动键——不带这个外键关联，`GetWorkOrderMulti_Item`查不出任何行，Audit实际上什么都不会确认。

**业务翻译**：审核一张模具投产单，不是简单把这张单据自己的状态改成"已审核"，而是把挂在它名下的一批Multi工单行、对应的领料单一次性批量确认/审核。错误提示文案（`PPM013_WorkOrderIsCancel`、`PPM001_Check_Suppend1`等）直接复用了领料单/普通工单模块的资源键——这些校验逻辑很可能是从PPM013/PPM001相关方法整段复制过来改造的，读代码时看到"PPM033方法体里冒出PPM013/PPM001的资源键"不要意外，这是本系统里又一处"代码从别处搬过来但没有全部本地化改名"的痕迹（与范式10"双向镜像方法命名陷阱"同类现象，这次发生在错误消息文案层面而不是方法名层面）。

### 2.2 PPM033.Close——完工数量强制对齐校验（L672-696）

```
Close(entity)
  若 entity.lstItem1 非空：
    查出对应明细 items（按fMOrderItemID）
    遍历 items：
      若 item.fQty != item.fFinishQty → 记录报错（含行号/工单号）
    若有报错 → 返回失败，不执行关闭
  否则：调用 _businessBase.Close(entity)
```

【伪代码提炼，逐字源码见L672-696】这是本模块唯一一处在标准生命周期动作里写了真实业务校验的Close实现，其余Submit/UnSubmit/Enable/UnEnable/Post/UnPost/UnClose全部是`return await _businessBase.X(entity);`的空壳直通（见L578-664/704-708，逐字核对无额外逻辑）。

### 2.3 PPM034——标准CRUD全空壳，真实逻辑在自定义DoAction里

```csharp
//[CusAction(nameof(AddAop))]//新增前后的切面    ← 注释掉，从未启用过AOP
public async Task<ApiResult> Add(PPM034_MWorkOrderBatchDoDTO entity)
{
    return await _businessBase.Add(entity);
}
```

L47-219全部是这种一行转发，Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Close/UnClose/CommonQuery无一例外。真正承载业务的是三个独立方法：

- `MouldWorkOrderSplit`（L255起）：把一张模具工单拆分成多条子批次。
- `UpdateWorkOrderMouldNo`（L727起）：批量修改一批工单上的模具编号字段。
- `MouldWorkOrderProduction`（L1036起）：批量报产，内部调用`InsertIssueList`（L613起）直接构造并插入`T_PPD_Work_Issue_Master`记录——**这是本方法组里唯一真正写库的地方，直接操作领料单主表，不经过PPM013/PPM003的Business层**。

**跨模块影响点（重要）**：`MouldWorkOrderProduction`绕过PPM013_WorkIssue和PPM003_WOConsumption的Business层，直接插入`T_PPD_Work_Issue_Master`——这意味着PPM013/PPM003里任何写在Business层（而不是数据库约束/触发器）的校验逻辑（如《工单领料与消耗》册讲的Strategy策略路由、Handler责任链校验），**批量报产这条路径完全绕开，不会执行**。二开时如果在PPM013/PPM003的Business层加校验，必须同时检查PPM034这条路径是否也需要同步加。

### 2.4 PPM012——标准CRUD为主，读取方在PPM001

PPM012自身的Add/Update挂了`[CusAction(nameof(AddAndUpdateAop))]`（L39/50），但Audit/UnAudit/Submit等其余动作（L70-217）同样全部是`_businessBase`直通空壳。PPM012本身不会主动去"应用"替代方案——真正消费这条记录的是PPM001：

```csharp
// PPM001_WorkOrderBusiness.cs L512-513
_Prod_Replace_Master = await _dal.Db.Queryable<T_PPD_Prod_Replace_Master>()
    .Where(o => o.fUpperOrderID == workOrder.fPlanOrderID
             && o.fStatusCode == 20   // 已审核
             && o.fCloseCode == 0)    // 未结案
    .ToListAsync();
```

**业务翻译**：工单从计划订单投放生成时，按"计划订单ID匹配 + 已审核 + 未结案"的条件查找是否存在替代方案；命中则改用替代料，不命中则按原始BOM。这条查询是PPM012唯一真正被"执行"的地方——PPM012自己的Business层没有任何方法会主动应用替代逻辑。

## 3 转单机制

本组三部分之间没有标准意义上的"转单"过滤器（TransOrder），关联方式各不相同：
- PPM033→Multi工单/领料单：外键`fMOrderID`+审核时批量联动（见2.1），不是选单转单。
- PPM012→PPM001工单：按`fUpperOrderID`（计划订单ID）+状态条件的查询匹配（见2.4），不是主动推送。
- PPM034→PPM001/PPM013：直接读写目标表（见2.3），不经过转单校验流程。

## 4 审核联动全景

| 动作 | 单据 | 联动内容 | 启停状态 |
|------|------|----------|----------|
| Audit | PPM033 | 批量确认关联Multi工单行（fIsConfirm等）+ 审核关联领料单（fStatusCode=Approved） | 活跃 |
| Close | PPM033 | 校验明细fQty==fFinishQty | 活跃 |
| Add/Update | PPM012 | `AddAndUpdateAop`切面（真实挂载，未逐行核实内部细节，二开前建议单独确认） | 活跃 |
| （被动读取，非联动） | PPM001审核/生成工单时查询PPM012 | 匹配已审核未结案的替代方案 | 活跃 |

## 5 Controller与DoAction端点表

| 端点 | 所属Controller | 说明 |
|------|-----------------|------|
| GetMouldAssignItems | PPM033_MouldOrderController | 查询哪些工单指定使用了某套模具 |
| UpdateWorkOrderMouldNo | PPM034_MWorkOrderBatchDoController | 批量更新工单上的模具编号 |
| MouldWorkOrderSplit | PPM034_MWorkOrderBatchDoController | 拆分模具工单为多条子批次 |
| MouldWorkOrderProduction | PPM034_MWorkOrderBatchDoController | 批量报产，直接写`T_PPD_Work_Issue_Master` |
| （无自定义端点，纯通用CRUD） | PPM012_WorkProdReplaceController | `InitController<PPM012_WorkProdReplaceDTO>`零覆写，L15-22 |

## 6 二开指南

- **扩展PPM034的批量报产逻辑时**：不能只改PPM013/PPM003的Business层，`MouldWorkOrderProduction`是独立的写库路径，两处逻辑需要同步维护，否则会出现"正常报产走了新校验，批量报产没走"的不一致。
- **给PPM033新增校验时**：注意Audit方法体本身已经很长（89-302行）且混杂了大量来自领料单模块的校验逻辑，新增校验前先理清当前代码是"确认Multi工单行"还是"审核领料单"这两条分支里的哪一条，避免加错位置。
- **给PPM012加自动化生成逻辑时**：目前没有任何代码会主动创建替代清单记录，如果要做"MRP运算自动建议替代方案"这类功能，需要新建调用入口，不能假设已有钩子。

## 7 技术风险

- PPM033.Audit方法体长达200余行，混合了多种校验（工单状态/BOM有效性/财务资料完整性），任何一处校验的错误消息拼装出错都可能导致误报或漏报，建议后续重构时按校验类型拆分成独立方法。
- PPM034的`MouldWorkOrderProduction`直接构造`T_PPD_Work_Issue_Master`记录插入，绕过了PPM013/PPM003 Business层的Strategy/责任链校验体系，是一个校验盲区，具体缺失哪些校验需要逐条对照《工单领料与消耗》册的责任链清单人工核实。
- PPM012无锁单保护的默认状态：`fMRPLockFlag`字段存在但本册未在Business层看到显式的锁定校验调用点，如果MRP重算不检查这个标记，已生效的替代方案可能被覆盖，建议在计划模块专册验证MRP运算侧是否真的读取并遵守这个标记。

## 8 跨模块影响点

- PPM033审核联动的领料单校验（BOM有效性、财务资料完整性）与《工单领料与消耗》册讲的PPM003/PPM013机制是同一套业务概念的另一次实现，但走的是完全不同的代码路径（PPM033自己的Audit方法内联，不调用PPM003/PPM013的Business层方法）——如果《工单领料与消耗》册未来发现PPM003/PPM013的校验逻辑有变化，PPM033这条独立实现的路径不会自动同步。
- PPM012的替代方案影响的是工单的实际用料，间接影响《工单领料与消耗》册讲的"已领数量三字段三路径"记账、也间接影响完工入库的成本归集（用了替代料，成本结构会不同于原始BOM）。
- PPM034绕过Business层直接写库的模式，如果之后FCM成本模块对`T_PPD_Work_Issue_Master`的完整性有隐含假设（比如假设所有领料记录都经过标准校验流程），批量报产生成的记录可能不满足这些隐含假设，属于潜在的跨模块数据一致性风险。

## 附录 实体速查表

**PPM033_MouldOrder（T_PPD_Mould_Order_Master）**：fMOrderID(PK)、fMOrderNo、fWipID、fBukrs、fMoSrcType、fMoTypeID、fMouldAssNo、fMouldNo、fStdManTime、fStdMachTime、fEmpID、fWorkShop、fTBeerQty、fStartDate、fFinishDate、fTFshBeerQty、fRemark、fStatusCode、fCreatorID、fCreator、fCDate、fApproverID、fApprover、fAppDate、fModifierID、fModifier、fModiDate、fCloseCode、fClose、fCloseID、fCloseNa、fCloseDate（IsIgnore：fBukName、fEmpCode、fDepartCode、fDepartName、fUnFshBeerQty、fEmpName、fMoSrcTypeDesc、fMoTypeDesc）

**PPM012_WorkProdReplace（T_PPD_Prod_Replace_Master）**：fReplaceID(PK)、fReplaceNo、fBukrs、fCRefUID、fRepPolicy、fRepMethod、fDate、fNeedDate、fQty、fRelQty、fUnitCode、fSalesOrderNo、fSalesSeqNo、fRefCode、fSFOrderNo、fSFSeqNo、fUpperOrderNo、fPlanMode、fRemark、fStatusCode、fStatus、fCreatorID、fCreator、fCDate、fApproverID、fApprover、fAppDate、fModifierID、fModifier、fModiDate、fCloseCode、fClose、fCloseID、fCloseNa、fCloseDate、fCProdID、fBaseQty、fBaseRelQty、fBaseUnitQty、fUnitQty、fMRPLockFlag、fIsCancel（IsIgnore：fBukName、fProdCode、fProdName、fProdName_En、fProdDesc、fProdDesc_En、fProdSpec、fRepPolicyDisp、fRepMethodDisp）
