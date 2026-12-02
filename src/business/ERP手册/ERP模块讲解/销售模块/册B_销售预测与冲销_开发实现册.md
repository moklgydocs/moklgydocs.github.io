# 销售预测与冲销 · 开发实现册

SDM007_SalesFcstType ｜ SDM008_SalesForecast ｜ SDM009_SalesFcstClash

![销售模块功能菜单](../../ERP模块菜单图片/销售模块.png)

![销售模块业务流程图](../../流程图/销售模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《销售预测与冲销 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

### 1.1 SDM007预测单类型（T_SDM_Fcst_Type）

无落库外的计算字段，是一张纯配置维护表：

| 字段 | 类型 | 说明 |
|------|------|------|
| fSFTypID | int (PK, Identity) | 预测单类型ID |
| fSFTypCode | string | 编号 |
| fSFTypName / fSFTypName_En | string | 中/英文描述（英文描述参与新增修改时的唯一性校验） |
| fIsMrp | bool | 是否参与MRP净需求计算 |
| fIsWriteOff | bool | 是否被真实订单冲销 |
| fEnable | bool | 启用标记 |

### 1.2 SDM008预测单（T_SDD_Fcst_Master + T_SDD_Fcst_Item）

主表`SDM008_SalesForecast`（映射`T_SDD_Fcst_Master`）关键字段：`fSFOrderID`(PK)、`fSFOrderNo`、`fSfTypID`、`fCustID`、`fCurrCode/fCurrRate/fSndCurrRate`（三币汇率）、`fCommitCode/fCommit`（提交状态）、`fCloseCode/fClose`（结案状态）、`fSalesOrderNo`（冲销后回填）、`fTotalTrAmt`等金额汇总字段（由`CalTotalAmount`对明细求和得出，非人工填写）。

明细表`T_SDD_Fcst_Item`（详见附录）核心是四组"只读+专用方法修改"的数量字段——`fKillQty`（冲销）/`fMakeQty`（生产）/`fSaleQty`（执行）/`fSelQty`（关联），全部是`private set`，每次通过`AddXxx`/`ReduceXxx`修改后自动触发`CheckCanOperate()`：

```csharp
// T_SDD_Fcst_Item.cs L209-229
public void CheckCanOperate()
{
    // 2025-05-06 经产品确认，不考虑手工做的，这里不能减生产数量fMakeQty
    if (fQty - fKillQty < 0)
    {
        throw new Exception("冲销数量不能大于预测数量!");
    }
    if (fKillQty < fSaleQty)
    {
        throw new Exception("执行数量不能小于冲销数量!");
    }
    if (fSelQty > 0)
    {
        if (fQty > fSelQty)
        {
            throw new Exception("数量不能大于关联数量!");
        }
    }
}
```

这是本组三张单据里唯一用"语言机制（private setter+强制方法）"而不是"if语句拦截"来固化业务规则的地方——直接赋值`item.fKillQty = xxx`在同项目其他代码里能编译通过，在这个类里不能，只能走`AddKillQty`/`ReduceKillQty`。

### 1.3 SDM009冲销单（T_SDD_Fcst_Clash_Master + T_SDD_Fcst_Clash_Item）

主表`fFTOrderID`(PK)、`fFTOrderNo`、`fSourceNo`（有值=订单自动生成）、`fFTSrcType`（"10"手工/"20"订单自动）、`fStatusCode/fCommitCode`。明细表`fSFOrderID/fSFSeqNo`定位被冲抵的预测行，`fSalesOrderID/fSalesSeqNo`定位发起冲销的订单行，`fQty`即本次冲销量。附录给出全字段。

## 2 生命周期与源码深读

### 2.1 SDM007：全生命周期空壳，仅两处真实校验

【伪代码提炼，逐字源码见`SDM007_SalesFcstType.Business/Actions/CheckAddAop.cs` L21-49、`CheckUpdateAop.cs` L21-49】
```
CheckAddAop.Before(ctx)
  若 fSFTypName_En 非空 且 全表存在同名(忽略大小写) → 抛"重复"异常
CheckUpdateAop.Before(ctx)
  同上，但排除自身fSFTypID
```
Add/Update通过`[CusAction(nameof(CheckAddAop))]`/`[CusAction(nameof(CheckUpdateAop))]`正确挂载（`SDM007_SalesFcstTypeBusiness.cs` L29、L43）。Delete/Audit/UnAudit/Submit/UnSubmit/Enable/UnEnable/Post/UnPost/Close/UnClose全部是`if (result.success) result = await _businessBase.XXX(entity); return result;`的直通空壳（L57-216），没有任何自定义逻辑——讲解时不要给这些动作编造它们不存在的业务含义。

### 2.2 SDM008：均化算法SFSplit

`SFSplit`（`SDM008_SalesForecastBusiness.cs` L713-853）是本册最值得逐段读的方法。核心步骤：

【伪代码提炼，逐字源码见L713-853，核心公式段落L760-816原文照抄如下】
```
SFSplit(entity)
  availableList = 明细中 fSplitCycleID≠0 且 fOrgSeqNo为空 且 fIsSplit≠true 的行
  若 availableList 为空 → "没有可均化的数据!"
  对每一行 item：
    校验 fNeedStartDate/fNeedEndDate/fSplitCycleID 均已填写，否则报错并指明第几行
    校验 开始日期>当前日期、结束日期>当前日期且>开始日期，否则报错
    fSplitCycle = GetSplitCycle(item.fSplitCycleID)   // 1→1天 2→7天 3→30天
    totalDays = (结束日期-开始日期).Days + 1
    若 totalDays ≤ fSplitCycle → "请设置均化日期大于均化周期!"
    cycles = ceil(totalDays / fSplitCycle)
    若 item.fQty < cycles → "请设置数量必须大于{cycles}!"
    daySplitCount = item.fQty / totalDays
    for j in 0..cycles-2:                              // 前 cycles-1 条整周期
      newItem = item的副本
      newItem.fQty = floor(daySplitCount * fSplitCycle)
      newItem.fOrgSeqNo = item.fRecordID; newItem.fRecordID = null
      newItem.fNeedStartDate = item.fNeedStartDate + j*fSplitCycle天
      newItem.fNeedEndDate   = newItem.fNeedStartDate + fSplitCycle-1天
      金额类字段按 (fSplitCycle/totalDays) 比例分摊
      newItem.fIsSplit = true
    lastItem = item的副本，fQty = item.fQty - 前面已分配量之和   // 收尾，保证总量不差
      fOrgSeqNo = item.fRecordID; fIsSplit = true
    item.fIsSplit = true   // 原行也标记
  批量Insert新行、批量Update原行（含fIsSplit）
  重排fSeqNo（ReSizefSeqNo）：原行在前，紧跟它拆出的所有新行
```
`GetSplitCycle`（L875-888）用30代表"月"周期，不是当月实际天数——跨月均化存在轻微周期漂移，讲操作规范时要提醒。

Add时的字段推导（`HandleCore`，L58-115）：`fPlanMode`默认`"MTS"`，`item.fRefCode`非空则改`"MTP"`（L100-104）；金额、汇率、基本单位数量换算全部在这里完成，不在AddAop里——**这是本组最重要的技术风险发现**，见2.4。

### 2.3 SDM008的隐藏死代码：AddAop.cs与UnAuditAop.cs从未被调用

`SDM008_SalesForecast.Business/Actions/`目录下有`AddAop.cs`和`UnAuditAop.cs`两个文件，各自实现了看起来重要的逻辑（AddAop设置`fIsImport=false/fSFSrcType="10"/fSourceNo=""`默认值；UnAuditAop做"已结案/已有冲销/已有生产计划"三重闸），但对`SDM008_SalesForecastBusiness.cs`全文grep`CusAction`：

```
$ grep -n "CusAction" SDM008_SalesForecastBusiness.cs
（无匹配）
```

`Add`（L49）和`UnAudit`（L341）方法上都没有`[CusAction(nameof(AddAop))]`/`[CusAction(nameof(UnAuditAop))]`这样的挂载特性——**这两个AOP类从未被系统调用过，是彻底的死代码**。真正生效的校验/赋值逻辑，是直接写在`Add`/`UnAudit`方法体内部的（`HandleCore`不设`fIsImport/fSFSrcType/fSourceNo`默认值；`UnAudit`方法体L344-372用DB查询完整实现了三重闸，包括AddAop没实现、UnAuditAop里标了`//todo`没写的"已有生产计划不允许反审核"检查）。功能上系统仍然正确（真实校验都在方法体里跑），但如果只看`Actions/`文件夹就以为这是生效的校验逻辑，会得出完全错误的结论——**方法论提醒：`Actions/`文件夹里存在同名文件不能证明它被调用，必须在对应的Business方法上找到`[CusAction(nameof(XXX))]`才算真正挂载**，这是"判断启用/停用要穷举全部调用点"这条范式的又一次验证，而且这次连"挂载特征"本身都不存在，比之前几次"调用点被注释"更彻底。

### 2.4 SDM008.UnAudit真实实现（三重闸，与UnAuditAop.cs对比）

【逐字源码，`SDM008_SalesForecastBusiness.cs` L341-376】
```csharp
public virtual async Task<ApiResult> UnAudit(SDM008_SalesForecastDTO entity)
{
    ApiResult result = new ApiResult() { success = true };
    var dbModel = await _businessBase.OperateServices.Db.Queryable<SalesForecast>()
        .Where(sf => sf.fSFOrderID == entity.Mst.fSFOrderID).FirstAsync();
    var hasClose = await _businessBase.OperateServices.Db.Queryable<T_SDD_Fcst_Item>()
        .Where(fi => fi.fSFOrderID == dbModel.fSFOrderID && fi.fCloseCode == 40).AnyAsync();
    if (dbModel.fCloseCode == 40 || hasClose)
    {
        result.success = false; result.msg = "已结案不允许反审核"; return result;
    }
    var hasClash = await _businessBase.OperateServices.Db.Queryable<T_SDD_Fcst_Clash_Item>()
        .Where(fc => fc.fSFOrderID == dbModel.fSFOrderID).AnyAsync();
    if (hasClash)
    {
        result.success = false; result.msg = "已有冲销单不允许反审核"; return result;
    }
    var hasWorkerPlan = await _businessBase.OperateServices.Db.Ado.GetIntAsync(
        @$"select top 1 1 from T_PPD_Work_Order_Item i with(nolock) left join T_PPD_Work_Order_Master m with(nolock) on m.fWOrderID=i.fWOrderID
                where m.fWoSrcType='60' and i.fSourceNo='{entity.Mst.fSFOrderNo}'") == 1;
    if (hasWorkerPlan)
    {
        result.success = false; result.msg = "已有生产计划不允许反审核"; return result;
    }
    if (result.success) result = await _businessBase.UnAudit(entity);
    return result;
}
```
注意这条SQL是字符串拼接`fSFOrderNo`，不是参数化查询——预测单号来自系统内部生成，理论上注入风险有限，但风格上和本系统其他地方大量使用的参数化查询不一致，二开时改造这段代码应优先补上参数化。

### 2.5 SDM009：冲销的真正落地方法

`Audit`（L90-129）：
```csharp
// SDM009_SalesFcstClashBusiness.cs L90-129（核心段落逐字摘录）
if (result.success)
{
    entity.lstItem1 = await _dal.Db.Queryable<T_SDD_Fcst_Clash_Item>()
        .Where(x => x.fFTOrderID == entity.Mst.fFTOrderID).ToListAsync();
    // 按 (fSFOrderID, fSeqNo==fSFSeqNo) 拼OR表达式反查对应的预测明细
    var updateItems = await _dal.Db.Queryable<T_SDD_Fcst_Item>().Where(expression).ToListAsync();
    if (updateItems.Count == 0) return result;

    var hasRecord = await _dal.Db.Queryable<ForecastRecord>().Where(r => r.fFTOrderID == entity.Mst.fFTOrderID).AnyAsync();
    if (hasRecord) { result.msg = "已有冲销记录,不能重复审核!"; result.success = false; return result; }

    result = await salesCommon.CreateFcstClashRecords(entity, updateItems, _dal.Db);
}
if (result.success)
{
    await salesCommon.LockInvAsync(entity, _dal.Db);   // 见2.6命名陷阱
}
```
`CreateFcstClashRecords`（`SalesForecast.cs` L18-138）逐条把冲销明细`fQty`累加进`item.AddKillQty(killQty)`（触发1.2节的`CheckCanOperate`不变量），同步写`ForecastRecord`流水表（记录"这条冲销单第几行"对应"哪张预测单第几行"，用于`UnAudit`时精确回滚），最后批量`Updateable<T_SDD_Fcst_Item>`只更新`fKillQty/fBaseKillQty/fSaleQty/fBaseSaleQty/fIsKilled`五个字段。

`UnAudit`（L137-161）反向操作：先`DeleteFcstClashRecords`（`SalesForecast.cs` L144-187，按`ForecastRecord`流水逆向`ReduceKillQty`）,再调基类`UnAudit`，再`UnLockInvAsync`还原锁库额度。`Delete`（L68-83）和`UnAudit`（L142-147）都先查主表`fSourceNo`是否有值，有值直接拦截，错误消息分别是"有来源单号的不允许删除"/"有来源单号的不允许反审核"。

### 2.6 锁库方法命名陷阱：LockInvAsync实际是"释放"

【逐字源码，`SalesForecast.cs` L196-252，节选核心分支】
```csharp
/// <summary>
/// 锁库的销售订单解除库存占用
/// </summary>
public async Task<ApiResult> LockInvAsync(SDM009_SalesFcstClashDTO entity, ISqlSugarClient _db)
{
    // 查 T_PPD_MRPRST_LockInv 里 fSrcType='2'(预测) 且单号/行号匹配的锁库记录
    foreach (var lockInvEntity in lockInvEntities)
    {
        var fTrQtqSum = forecastItems.Where(...).Sum(q => q.fQty) ?? 0;
        lockInvEntity.fUnLockInvQty = (lockInvEntity.fUnLockInvQty ?? 0) + fTrQtqSum;   // 增加
    }
    await _db.Updateable(lockInvEntities).UpdateColumns(r => new { r.fUnLockInvQty })...
}
```
`UnLockInvAsync`（L260-305）结构几乎一样，唯一差异是这一行改成`fUnLockInvQty -= fTrQtqSum`（减少）。字段`fUnLockInvQty`语义是"已释放的锁库额度"，`LockInvAsync`让它增加=释放更多，`UnLockInvAsync`让它减少=收回释放、恢复锁定——方法名和字段增减方向正好相反，命名本身具有误导性。二开或排查锁库异常时，必须以方法体内`+=`还是`-=`为准，不能靠方法名判断这段代码在"锁"还是在"解锁"。

### 2.7 SDM009的CheckAddAop/UpdateAop：真正挂载但含近乎重复的实现

`SDM009_SalesFcstClashBusiness.cs`上`Add`挂`[CusAction(nameof(CheckAddAop))]`（L40）、`Update`挂`[CusAction(nameof(UpdateAop))]`（L54），这两个都是真的挂载生效的（与2.3的SDM008对照，这里做对了）。但`CheckAddAop.cs`（L21-92）和`UpdateAop.cs`（L21-95）里"校验明细数量不超过预测单可冲销余量"这段逻辑几乎逐行相同（都是`fQtys <= t_SDD_Fcst_Item?.fQty - t_SDD_Fcst_Item?.fKillQty`，连同一行"2025-05-06经产品确认"的注释都原样复制了一份），是本组第二处值得抽公共方法的重复代码。

## 3 转单机制

订单侧`SDM004_SalesOrderBusiness.CreateForecast`（约L1864-2000）是唯一的自动转单入口，不经过SDM009的标准Add→Audit两步，而是"一次性拼好主表+明细，直接调Add，再手动补跑Audit该做的两件事"：

```csharp
// SDM004_SalesOrderBusiness.cs L1920-1997（核心结构，节选去掉字段赋值细节）
var clashMaster = new T_SDD_Fcst_Clash_Master {
    fSourceNo = model.fSalesOrderNo,
    fFTSrcType = "20",
    fStatusCode = 20,      // 直接写死"已审核"，不经过Audit()
    fStatus = "已审核",
    _ExtFlags = 8,         // 允许更新审核标志
    fCommitCode = 10,      // 直接写死"已提交"
    fCommit = "已提交",
    ...
};
var saleFcstClashBiz = App.GetService<IBusinessProvider>().GetBusiness<SDM009_SalesFcstClashDTO>();
result = await saleFcstClashBiz.Add(new SDM009_SalesFcstClashDTO { Mst = clashMaster, lstItem1 = clashItems, fIsTurnOrder = true });
// Add()只落库，不会触发SDM009.Audit()里的CreateFcstClashRecords/LockInvAsync，所以这里手动补跑：
await salesCommon.LockInvAsync(new SDM009_SalesFcstClashDTO { Mst = clashMasterEtity }, _dal.Db);
result = await salesCommon.CreateFcstClashRecords(new SDM009_SalesFcstClashDTO { Mst = clashMaster, lstItem1 = clashItems }, usedItems, _dal.Db, true);
```

**转单条件的业务翻译**：`fStatusCode=20`+`_ExtFlags=8`这个组合是本系统里"跳过标准审核流程直接落地一张已审核单据"的标准手法（第三次出现，前两次是采购核价单PUM003.AddPrice、销售报价单TurnSoPrice）。`fIsTurnOrder=true`标记这次Add是"转单"而不是"手工新增"，`CheckAddAop`里能看到通过`fFTOrderNo`是否已有值来判断走不走"单据编码不能为空"分支，转单场景下编码已经由上游生成好，不会触发这条校验。

**候选预测行匹配算法**（`CreateClashBySalesItem`+`ReSortFcstList`，L2008-2084）已在册A 2.4/4.2详述，此处补充字段映射表：

| 订单侧字段 | 冲销明细字段 | 说明 |
|-----------|-------------|------|
| saleItem.fSalesOrderID/fSeqNo | fSalesOrderID/fSalesSeqNo | 记录冲销由哪张订单哪一行发起 |
| fcst.fSFOrderID/fSeqNo | fSFOrderID/fSFSeqNo | 记录冲抵的是哪张预测单哪一行 |
| min(salesQty剩余, fcst可冲销余量) | fQty | 贪心逐行分配，订单量分完为止 |

## 4 审核联动全景

| 触发方 | 被联动方 | 联动内容 | 启停状态 |
|--------|----------|----------|----------|
| SDM004订单Audit | SDM009冲销单（Add，非Audit） | fIsWriteOff=true的预测类型对应的预测行按贪心算法冲抵 | 活跃 |
| SDM009.Audit（人工新增场景） | 预测明细fKillQty等字段 + T_PPD_MRPRST_LockInv | CreateFcstClashRecords写冲销量 + LockInvAsync释放锁库 | 活跃 |
| SDM009.UnAudit | 预测明细还原 + 锁库还原 | DeleteFcstClashRecords + UnLockInvAsync | 活跃 |
| SDM008.Add | 默认字段赋值（fIsImport/fSFSrcType/fSourceNo） | **设计上应由AddAop.cs承担，但该文件是死代码，未挂载** | 已失效（见2.3） |
| SDM008.UnAudit | 三重闸校验 | 由UnAudit方法体直接实现（非UnAuditAop.cs） | 活跃（挂载位置和文件位置不一致） |

## 5 Controller与DoAction端点表

| 单据 | Controller | 自定义端点 | 说明 |
|------|------------|-----------|------|
| SDM007 | `SDM007_SalesFcstTypeController` | 无 | 完全依赖`InitController<T>`基类的通用CRUD路由，无任何自定义Action |
| SDM008 | `SDM008_SalesForecastController` | `SFSplit` / `GetDataSource` | 均通过`business.DoAction("SFSplit"/"GetDataSource", entity)`路由；`GetDataSource`额外按当前用户可见客户/公司范围拼`fDefaultWhere`过滤下拉数据源 |
| SDM009 | `SDM009_SalesFcstClashController` | 无 | 同SDM007，纯通用CRUD |

`SDM008_SalesForecastBusiness.DoAction`（L899-941）的路由结构：

【伪代码提炼，逐字源码见L899-941】
```
DoAction(action, o)
  case "SFSplit"       → 调用 SFSplit(entity)
  case "GetDataSource" → 调用 GetDataSource(entity)
  default:
    若 action == "setdb"/"setuser" → 平台内部初始化调用，直接透传
    若 action == "getdb"           → 返回内部缓存的db对象
    否则                            → 返回 success=true 的空结果（兜底，避免平台通用DoAction框架报错）
```

## 6 二开指南

**扩展点清单**：
- 均化周期类型目前硬编码三档（1/7/30天）在`GetSplitCycle`方法里，若要支持自定义周期天数，需要改这个方法并同步调整`fSplitCycleID`枚举含义。
- 冲销匹配算法（`ReSortFcstList`+`CreateClashBySalesItem`）是私有方法，写死在`SDM004_SalesOrderBusiness`内部，不是可注入替换的策略类——如果未来要支持"按客户优先""按项目优先"等不同匹配策略，需要先把这段逻辑抽成可配置的策略接口。

**开发约束（铁律）**：
1. 修改`T_SDD_Fcst_Item`的`fKillQty/fMakeQty/fSaleQty/fSelQty`必须走`AddXxx`/`ReduceXxx`方法，不要试图绕开私有setter（正常情况下编译器会阻止直接赋值，但通过反射等手段绕过会破坏`CheckCanOperate`不变量）。
2. 如果要给SDM008新增字段级校验，先确认目标方法上有没有`[CusAction(nameof(YourAop))]`——`Actions/`文件夹里放一个类不会自动生效，AddAop.cs/UnAuditAop.cs就是反面教材。
3. 冲销单`fSourceNo`有值的记录不允许人工删除/反审核，二开任何"批量清理冲销单"的脚本都要先过滤掉这类记录，否则会破坏订单和预测之间已经建立的对应关系。

## 7 技术风险

1. **AddAop.cs/UnAuditAop.cs死代码**（见2.3）——技术债，建议清理或补上挂载特性，避免后续维护者误读。
2. **均化的"30天代表一个月"存在周期漂移**——跨月均化，2月和8月的实际天数不同，但都按30天切分，长期使用会导致均化周期边界与自然月渐行渐远。
3. **`UnAudit`里的SQL用字符串拼接单号**（2.4），风格与项目内主流参数化查询方式不一致。
4. **CheckAddAop.cs与UpdateAop.cs（SDM009）近乎逐行重复的校验逻辑**（2.7），包含同一段业务注释的重复摘录，建议抽公共方法。
5. **`CreateForecast`手动重放Audit的副作用**（第3章）——如果未来SDM009.Audit()增加新的联动步骤，`CreateForecast`这条"抄近路"不会自动获得，需要人工同步维护两处逻辑。
6. **`test.cs`（`SDM009_SalesFcstClash.Model/test.cs`）是空的占位类**，无任何字段和引用，纯遗留文件，二开清理代码时可以直接删除，不影响任何功能。

## 8 跨模块影响点

- **→ MRP净需求计算**：`fIsMrp=true`的预测类型产生的预测行，扣除已冲销部分（`fQty-fKillQty`），作为MRP毛需求的一部分输入；`fIsWriteOff`控制的冲销机制正是为了避免"预测的这部分需求"和"已经变成真实订单的需求"被MRP重复计算。
- **→ 库存锁定表T_PPD_MRPRST_LockInv**：预测审核时的锁库、冲销时的释放/收回，都直接操作这张MRP相关的锁库表，是本组单据除了自身表结构外，唯一会写的外部表。
- **→ 生产工单T_PPD_Work_Order**：SDM008反审核前会查询是否已有来源类型60（预测转生产）且来源单号匹配的工单行存在，说明预测在生产侧确实有下游消费方，但具体"预测如何转生产计划"的完整链路留给未来的生产/计划模块专册展开，本册只确认了这个反向查询点的存在。
- **← 销售订单SDM004**：本组唯一的上游触发方，`CreateForecast`是连接两个模块的关键方法，改动销售订单的审核联动逻辑时，必须同步确认这条方法是否受影响。

## 附录 实体速查表

### T_SDM_Fcst_Type（预测单类型，共22字段，全部落库，无IsIgnore）

fSFTypID / fSFTypCode / fSFTypName / fSFTypName_En / fPrefix / fIsMrp / fIsWriteOff / fRemark / fStatusCode / fStatus / fCreatorID / fCreator / fCDate / fApproverID / fApprover / fAppDate / fModifierID / fModifier / fModiDate / fEnable / fEnableID / fEnableNa / fEnableDate

### T_SDD_Fcst_Master（预测单主表，节选非通用审计字段）

fBukrs / fSFOrderID(PK) / fSFOrderNo / fDate / fSfTypID / fStatusCode / fDepartID / fSFSrcType / fSourceNo / fCustID / fSalerID / fTermsCode / fCurrCode / fCurrRate / fSndCurrRate / fIsImport / fCommitCode / fCloseCode / fSalesOrderNo / fTotalTrAmt / fTotalAmt / fTotalProfitAmt / fProfitRate / fIsNegProfit（`fBukName/fSFTypCode/fSFTypName/fSFTypName_En/fDepartCode/fDepartName/fSFSrcTypeName/fCustCode/fCustName/fUserCode/fUserName/fTermsName/fCurrName`均为`IsIgnore`关联展示字段，不落库）

### T_SDD_Fcst_Item（预测单明细，节选核心业务字段）

fRecordID(PK) / fSFOrderID / fSeqNo / fCustID / fProdID / fQty / fNeedStartDate / fNeedEndDate / fSplitCycleID / **fKillQty/fMakeQty/fSaleQty/fSelQty（private set，见1.2）** / fIsKilled / fOrgSeqNo / fIsSplit / fSourceNo / fSourceSeq / fPlanMode / fIsHaveMrp / fMrpLockFlag / fCostPrice / fProfitAmt（`fSplitCycleName/fProjectName/fProdName_En等`均为`IsIgnore`）

### T_SDD_Fcst_Clash_Master（冲销单主表）

fBukrs / fFTOrderID(PK) / fFTOrderNo / fDate / fStatusCode / fDepartID / fSalerID / fCommitCode / fSourceNo / fFTSrcType（`fBukName/fDepartCode/fDepartName/fSalerCode/fSalerName`为`IsIgnore`）

### T_SDD_Fcst_Clash_Item（冲销单明细）

fRecordID(PK) / fFTOrderID / fSeqNo / fSFOrderID / fSFSeqNo / fProdID / fQty / fBaseQty / fSalesOrderID / fSalesSeqNo / fSourceNo / fSourceSeq（`fSFOrderNo/fSalesOrderNo`为`IsIgnore`展示字段）
