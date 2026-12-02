# 采购申请询价与核价 · 开发实现册

PUM007_PurRequest ｜ PUM002_PurQuote ｜ PUM003_PurPrice

![采购模块功能菜单](../../ERP模块菜单图片/采购模块.png)

![采购模块业务流程图](../../流程图/采购模块流程图.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《采购申请询价与核价 · 业务与设计册》、《全局精髓与模块关联册》（采购链收尾时同步更新对应条目）。

**源码坐标**：
- 申请：业务 `Business\PUM\PUM007_PurRequest\PUM007_PurRequest.Business\PUM007_PurRequestBusiness.cs`（2379行），转单过滤 `...\TransOrder\PUM007TransOrderFilter.cs`
- 报价：业务 `Business\PUM\PUM002_PurQuote\PUM002_PurQuote.Business\PUM002_PurQuoteBusiness.cs`（2523行）
- 核价：业务 `Business\PUM\PUM003_PurPrice\PUM003_PurPrice.Business\PUM003_PurPriceBusiness.cs`（680行）
- 取价（跨模块，见第3.4节）：`Business\PUM\PUM004_PurchaseOrder\PUM004_PurchaseOrder.Business\PUM004_PurchaseOrderBusiness.cs` L1530（GetPricing）、L1574（CheckPricing）

## 1 数据实体与表结构

### 1.1 申请单主表 PurRequest（表 T_PUD_Purchase_Request）

| 组 | 字段 | 说明 |
|----|------|------|
| 标识 | fPrayBillID主键 / fPrBillCode单号 / fPrayDate日期 | — |
| 组织 | fBukrs / fPlantID工厂 / fDepartID需求部门 / fRequestBuyerID需求人 | — |
| 业务 | fPuTypID采购类型 / **fSourceNo+fPRSrcType来源**（MRP追溯） | — |
| 需求属性 | fIsSalesOrder（销售订单拉动）/ fIsProject（项目）/ fIsSample（样品） | 三个布尔标记驱动不同后续口径 |
| 执行人 | fBuyerID采购员（指派后回填） | — |
| 状态 | 标准三件套（fStatusCode/fCommitCode/fCloseCode）+ 审计组 | — |

### 1.2 申请明细 PurRequestItem（需求语义无价格）

| 字段 | 真实含义 | 开发要点 |
|------|----------|----------|
| fQty / fBaseQty | 申请数量（双单位） | — |
| **fAccumulateQty** | 累计订货数量（订单回写） | 申请的执行跟踪器——订单增删改都联动它 |
| fSuggestVdrID | 建议供应商（默认0="无建议"） | 仅建议——权限设计上需求部门不应有供应商档案维护权 |
| fOrderAffirm | 确认/状态标志（0=变更中；5=待结案确认） | ⚠一个字段承载两层语义，源码里分别在转单过滤（=5排除）和邀请报价校验（=0拦截）两处被使用，见3.1 |
| fPlanOrderID/fPlanOrderNo | MRP计划订单ID/单号 | MRP直连外键 |
| fBomID/fVersion/fDesignVersion | BOM版本/图号版本 | 非标件采购的版本锁定 |

### 1.3 报价单主表 PurQuoteMst（表 T_PUD_Purchase_Quote）

| 字段 | 含义 | 开发要点 |
|------|------|----------|
| fEndDate | 报价截止日（必填，DateTime） | 过期报价不可转核价（CommonQuery里做展示层判断，见2.3） |
| fIsTurnPrice | 已转核价标记 | 只有当同一张报价单**全部**明细行都转完核价，主表才回写此标记（见3.2的GetReWriteQuoteMst） |
| fEnable | 启用（主表级） | 审核时自动置true（"审核既启用"，见2.3），不是手工点启用按钮 |
| fVdrID/fTermsCode/fCurrCode | 供应商/账期/币别 | 一单一供应商——多选供应商时Add方法按供应商拆单（见2.2） |

### 1.4 报价明细 PurQuoteItem（表 T_PUD_Purchase_Quote_Item）

关键字段：fQtyF/fQtyT阶梯区间、fNetPrice/fPrice/fTaxRate价格三层、fDisRate折扣率、fVdrProdCode等供应商货号、**fPrayItemIDRemark**（申请行ID，逗号分隔存多值——核价直生订单链路的隐藏外键，生成源头见3.1）、fIsTurnPrice（行级已转标记）。

### 1.5 核价单主表 T_PuD_Purchase_Price / 明细 T_PuD_Purchase_Price_Item

| 字段 | 含义 |
|------|------|
| fPPSrcType | 来源类型（"20"=报价转单） |
| fEnable（主表） | 这批价格整体是否可被订单引用 |
| fEnable（明细，行级独立） | 比整单作废更细——停一行价格不动其他行，Enable()动作会先禁用冲突旧行再启用新行（排他性，见2.4） |
| fQtyF/fQtyT + fBaseQtyF/fBaseQtyT | 阶梯价数量区间（双单位） |
| fBegDate/fEndDate | 有效期起止 |
| fEndVendor/fEndCust | 终端供应商/终端客户（渠道价两端限定） |
| fSalePrice/fProfitRate | 销售参考价/毛利率——审批决策辅助 |
| fSourceNo/fSourceSeq | 来源报价单号/行号 |

**⚠实体命名空间重复（技术风险，见第7章）**：`T_PuD_Purchase_Price_Item` 在代码库中存在两处定义——`ZURU_ERP.Base.BusinessModel.Pu.PurPrice`（70个属性，字段更全）与 `ZURU_ERP.Base.BusinessModel.Pu.PuOrder`（58个属性，字段较少）。PUM002/PUM003 的 Business 层 using 指令里只显式引入了 `Pu.PuOrder`，`T_PuD_Purchase_Price`（主表，仅存在于 `Pu.PurPrice`）仍能被无歧义解析，说明项目里存在隐式的全局 using。二开时**必须先确认实际生效的是哪个类定义**，不要凭文件名或目录名猜测，本册字段速查表（附录）以 `Pu.PurPrice` 目录下的70字段版本为准。

## 2 生命周期与源码深读

### 2.1 申请单审核方法（PUM007_PurRequestBusiness.cs L233-335）

```csharp
public async Task<ApiResult> Audit(PUM007_PurRequestDTO entity)
{
    await _businessBase.OperateServices.Db.Ado.BeginTranAsync();   // ★决策①显式事务包裹
    try
    {
        apiResult = await _businessBase.Audit(entity);
        if (apiResult.success)
        {
            if (entity.lstItem1 is null || entity.lstItem1.Count == 0)
            {   // 前端未传明细时补查库（不信任前端）
                var li = ...Queryable<PurRequestItem>().Where(x => x.fPrayBillID == ...).ToList();
                entity.lstItem1 = li;
            }
            #region 审核成功后,判断累计数量=数量 自动结案
            /*变更后,需要审核确认,若此时的数量等于累计订货主数量,自动结案*/
            var liItem = entity.lstItem1.Where(x => x.fOrderAffirm != 5
                && x.fCloseCode == 0
                && (x.fQty - x.fAccumulateQty == 0)).ToList();      // ★决策②需求已满→自动结案
            if (liItem.Count > 0)
            {
                entity.lstItem1 = liItem;
                apiResult = await _businessBase.Close(entity);       // 复用标准Close
            }
            #endregion
        }
    }
    catch (Exception ex)
    {
        await ...RollbackTranAsync();
        return ApiResult.Failed("审核失败");
    }
    await ...CommitTranAsync();
    // ★决策③注释原文："为了不影响审批流的审核,审核后的逻辑不包含在事务内"
    #region 生成销售预测
    if (apiResult.success)
    {
        DataTable dt = await ...GetDataTableAsync("SDM_CreateFcstSO_PurRequest", paramList);  // ★决策④
        if (dt.Rows[0]["fok"].ToString() != "1")
            apiResult.msg = $"销售预测单自动创建失败({dt.Rows[0]["fmsg"]})!";
    }
    #endregion
}
```

四个设计决策：①审核主体进事务（结案失败回滚审核）；②`fQty-fAccumulateQty==0`的行自动Close（变更改量场景省一次人工结案）；③预测生成放事务外（审批流与预测解耦，失败只报msg不回滚审核）；④存储过程SDM_CreateFcstSO_PurRequest生成预测——与订单册的SDM_CreateFcstSO_PurOrder同族，是采购需求同步预测池的双入口（申请/订单各一个）。**注意一个被注释的联动**：L280-314"生成待确认工艺"整段被注释停用，与GetPricing/CheckPricing（见3.4）同类，二开前先扫描注释区。

### 2.2 申请单反审核的级联删除（L343-358）

```csharp
public async Task<ApiResult> UnAudit(PUM007_PurRequestDTO entity)
{
    var liItemID = entity.lstItem1.Select(x => x.fPrayItemID).ToList();
    /*删除待确认工艺表*/
    await ...Deleteable<T_Pub_Route_Prod_Item>()...ExecuteCommandHasChangeAsync();
    await ...Deleteable<T_Pub_Route_Prod>().Where(x => liItemID.Contains(x.fPrayItemID))...;
    /*删除销售预测单*/
    await ...Deleteable<T_SDD_Fcst_Item>()...；
    await ...Deleteable<SDM008_SalesForecast>().Where(x => x.fSourceNo == entity.Mst.fPrBillCode)...;
    return await _businessBase.UnAudit(entity);
}
```

设计范式：**衍生数据的逆向清理**——审核生成了什么（预测/工艺），反审核就删什么，且按 fSourceNo=申请单号精确定位（不误删别人生成的预测）。任何"审核生成衍生数据"的二开，必须成对实现"反审核删除"。

### 2.3 报价单"审核即启用"（PUM002_PurQuoteBusiness.cs L244-250 + L2142-2154）

```csharp
[CusAction(nameof(AuditAop))]
public async Task<ApiResult> Audit(PUM002_PurQuoteDTO entity)
{
    //【22171】:审核既启用
    await EnablePurQuote(entity);
    return await _businessBase.Audit(entity);
}

private async Task EnablePurQuote(PUM002_PurQuoteDTO entity)
{
    var purQuote = await ...Queryable<PurQuoteMst>().FirstAsync(x => x.fPuQuoteID == entity.Mst.fPuQuoteID);
    if (purQuote != null)
    {
        purQuote.fEnable = true;
        purQuote.fEnableDate = ...GetDate();
        purQuote.fEnableID = App.User.fUserCode;
        purQuote.fEnableNa = App.User.fUserName;
        await ...Updateable(purQuote).ExecuteCommandHasChangeAsync();
    }
}
```

业务翻译：审核动作在标准Audit之外，额外把主表fEnable置true并盖启用戳——审核这一个按钮同时完成"状态确认"和"资格授予"两件事。反审核（L257-261）是对基类方法的直通调用，没有反向清除fEnable的对称逻辑——**这是一个不对称点**：审核会启用，但反审核不会同步禁用，若走反审核后fEnable仍为true，需要二开时留意是否要补上对称清理。

### 2.4 报价单/核价单"禁反审核"的真实实现层（前端权限，非后端硬拦截）

报价单 CommonQuery（L583-602）：

```csharp
rights.BaseRight.fUnAudit = 0;
rights.BaseRight.Rmk += " PUM002不允许反审核";
```

核价单 CommonQuery（L368-369）：

```csharp
rights.BaseRight.fUnAudit = 0;
```

核价单 Business.UnAudit（L166-170）：

```csharp
[CusAction(nameof(UnAuditAop))]
public async Task<ApiResult> UnAudit(PUM003_PurPriceDTO entity)
{
    return await _businessBase.UnAudit(entity);
}
```

**业务翻译（重要更正）**：这两处"禁止反审核"的表述，实际都是查询接口返回的权限对象里把 `fUnAudit` 标记置0，控制前端按钮是否显示；Business层的UnAudit方法本身是对基类方法的直通调用，**没有任何额外的业务校验去阻止反审核请求本身**。走界面操作路径时约束是生效的，但这不是数据库/服务层的硬约束。**这条发现应更新到事实库（见本册末尾"发现汇报"）**。

### 2.5 核价单Enable的排他性启用（L199-216）

```csharp
[CusAction(nameof(EnableAop))]
public async Task<ApiResult> Enable(PUM003_PurPriceDTO entity)
{
    List<PUM003_PurPriceDTO> li = entity.UnEablePrice as List<PUM003_PurPriceDTO>;
    if (li.Count > 0)
    {
        foreach (var item in li)
        {
            apiResult = await _businessBase.UnEnable(item);   // 先禁用冲突的旧行
            if (!apiResult.success) return apiResult;
        }
    }
    return await _businessBase.Enable(entity);                // 再启用新行
}
```

业务翻译：手工启用一条核价明细时，若与其它已启用行存在数量段/日期段冲突，前端会把冲突行放进 `entity.UnEablePrice` 一并传来，后端先禁用它们再启用新行——**启用是排他性的**，不允许两条互相冲突的有效价格同时存在。

## 3 转单机制

### 3.1 申请 → 报价（TransferQuote / TransPurQuoteTemp，PUM002 L1406-1573）

```
TransPurQuoteTemp(model)
  校验系统参数PurchaseMode（集团采购/独立采购）已维护，否则拒绝
  多公司申请且非集团采购模式 → 拒绝（"非集团采购,不允许存在多个公司的申请单,请检查!"）
  申请主表状态∈{未审核(0), 已结案(40), 变更中(fOrderAffirm==0), 作废} → 拒绝
  申请明细状态∈{已结案(40), 作废} → 拒绝
  按(fProdID, fRefUID, fUnitCode)分组汇总多条申请行的数量，生成
    fPrayItemIDRemark = string.Join(",", 分组内所有fPrayItemID)   // ★逗号分隔多值外键的生成源头
  以GUID为键，写入报价暂存表 PurQuoteMst_Temp / PurQuoteItem_Temp（不是正式报价单）
  返回fGUID给前端，前端展示暂存数据、补选/确认供应商后，再走正式Add生成PurQuoteMst/Item
```
【伪代码提炼，逐字源码见 PUM002_PurQuoteBusiness.cs L1406-1573】

业务翻译：申请转报价不是一步到位——先落一张"暂存"记录（GUID标识，供应商信息还是空的），前端让采购员补充/确认供应商后才真正生成正式报价单。这个两阶段设计的意义是**给采购员一个确认窗口**，避免系统自动生成的询价对象不符合实际（比如系统按历史供应商推荐了一家已经停用的厂商）。**fOrderAffirm=0 在这里的语义是"变更中"**，与申请单转订单过滤条件里 fOrderAffirm=5（"待结案确认"）是同一字段的两种取值语义，二开时不要混淆。

### 3.2 报价 → 核价（TransPurPrice，PUM002 L1574-1743；AddPrice，L1744+）

**核价单"转单即已审核"的源码证据**（AddPrice方法内）：

```csharp
T_PuD_Purchase_Price entityMst = new T_PuD_Purchase_Price();
entityMst.fStatusCode = 20;              // ★直接写死为"已审核"状态码，不经过Audit方法
entityMst.fStatus = "已审核";
entityMst.fApproverID = App.User.fUserCode;   // 审批人字段也在这里直接填好
entityMst.fApprover = App.User.fUserName;
entityMst.fAppDate = _businessBase2.OperateServices.CurrentTime;
...
entityMst.fCommitCode = 0;               // ⚠注意：提交状态仍是"未提交"
entityMst.fCommit = "未提交";
```

**反直觉点**：新建的核价单同时呈现"未提交"与"已审核"两个状态字段的组合——正常流程应该是先提交后审核，这里是跳过提交、直接把状态码钉死成已审核。这不是bug，是设计选择：核价单的"存在"本身就代表审批已经完成（比价结果经报价单的审核环节确认过），没有必要再走一次提交-审核的表单流程。

转价整体流程：

```
TransPurPrice(model)
  UnEnablePriceItem/Mst：解析前端选中要"停用"的旧核价行，若同一核价单所有明细都被停用则连主表一起停用
  AddPrice：构建新核价DTO，fStatusCode写死20，若报价单主表fBukrsList含多公司则按公司拆分成多张核价单
  事务：
    逐个公司Add新核价 → 失败整体回滚
    执行旧核价的禁用（若有）
    回写报价单明细/主表的fIsTurnPrice=true
      主表回写条件（GetReWriteQuoteMst）：仅当该报价单"所有"明细都已转核价才回写主表标记，
      SQL用NOT EXISTS核对没有未转价(fIsTurnPrice=0)的明细残留
  提交事务
```
【伪代码提炼，逐字源码见 PUM002_PurQuoteBusiness.cs L1574-1743】

### 3.3 核价 → 订单：四级 JOIN 回溯 SQL（PUM003_PurPriceBusiness.cs L605-679, RequestToOrder）

前置校验（L610-627）：先查核价明细对应的主表fEnable，若为false直接拦截——"生成失败，当前核价单XX不可生成采购订单"。

```sql
SELECT y.fPrayItemID, B.fVdrID, B.fCurrCode, B.fTermsID, ...
FROM T_PUD_Purchase_Price_Item A                    -- ①核价明细
INNER JOIN (
    SELECT x.fPuQuoteNo, x.fVdrID, x.fCurrCode, z.fTermsID,
           y.fSeqNo, y.fPrayItemIDRemark, y.fTaxCode, y.fTaxRate
    FROM T_PUD_Purchase_Quote x
    INNER JOIN T_PUD_Purchase_Quote_Item y
        ON x.fPuQuoteID=y.fPuQuoteID AND y.fPrayItemIDRemark<>''   -- ②报价明细的申请行备注非空
    LEFT JOIN T_Fi_Payment z ON x.fTermsCode=z.fTermsCode
) B ON A.fSourceNo=B.fPuQuoteNo AND A.fSourceSeq=B.fSeqNo          -- ③核价行↔报价行
INNER JOIN T_PUD_Purchase_Request_Item y
    ON CHARINDEX(','+CAST(y.fPrayItemID AS VARCHAR(50))+',',
                 ','+B.fPrayItemIDRemark+',')>0                     -- ④报价备注↔申请行（逗号分隔多值）
    AND y.fOrderAffirm<>5 AND y.fCloseCode=0
    AND ISNULL(y.fIsInValid,0)=0 AND y.fQty-y.fAccumulateQty>0     -- ⑤申请行可转单五条件
WHERE A.fRecordID IN (...)
```

逐点拆解：①核价明细是回溯起点；②报价明细的fPrayItemIDRemark非空才参与JOIN，即"手工建的核价"（非报价转来）不会走到这条链；③核价行通过来源单号+行号锚定报价行；④CHARINDEX配合前后补逗号（`,`+值+`,`）是逗号分隔多值关联的标准写法，防止`5`误配`15`；⑤申请行的可转单条件与`PUM007TransOrderFilter.cs`（申请转订单的过滤器）完全一致——**同一套业务规则在两个模块用同一份条件表达式复用**，不是共享代码，是各自抄一份保持字面一致，改一处必须记得改另一处。

匹配成功后，通过 `ModuleLoader.LoadModule("PUM004_PurchaseOrder.Business","PUM004_PurchaseOrderBusiness","RequestToOrder",...)` 直接调用采购订单模块的申请转订单方法——**跨模块复用走ModuleLoader反射调用，不复制转单逻辑**。

### 3.4 【重要发现】GetPricing/CheckPricing 十一要素自动取价已完全是死代码

`PUM004_PurchaseOrderBusiness.cs` 里定义了 `GetPricing`（L1530）与 `CheckPricing`（L1574）两个私有方法，用于按十一要素自动匹配核价单价格、以及校验"无核价不可保存"。**核实结果**：这两个方法在全文件范围内**唯一的调用点都被注释掉**：

```csharp
// L586（Add/转单流程中原本应触发自动取价的位置）
//await GetPricing(entity, prodList);

// L3059（原本应触发取价校验的位置）
//    apiResult = await CheckPricing(model, prodIds);
```

**业务翻译**：这不是"校验逻辑失效但取价还生效"（事实库过去的表述），而是**取价动作本身也没有被调用**——十一要素匹配的方法体虽然还完整存在于代码里，但当前系统里订单获取价格完全依赖两条活跃路径：申请/核价直生订单时把价格随字段映射一次性带过去（见3.1/3.3），或订单手工录入/选择核价。自动按十一要素"实时匹配"这件事目前不会在任何操作下被触发。二开如果要恢复这个能力，仅取消注释是不够的，需要重新验证十一要素匹配逻辑与当前实体字段是否还对得上（该方法可能已经和后续字段变更脱节）。

## 4 审核联动全景

| 单据 | Audit联动 | UnAudit联动 | 启停状态 |
|------|-----------|-------------|----------|
| 申请单 | 需满自动结案 + 生成销售预测（存储过程，事务外） | 级联删除预测+待确认工艺 | 生成待确认工艺已注释停用 |
| 报价单 | 主表fEnable自动置true（"审核既启用"） | 无对称清理（不会把fEnable改回false） | 反审核为前端权限隐藏，非后端硬拦截 |
| 核价单 | 无（新增即写死已审核，Audit方法无额外逻辑） | 无额外逻辑 | 反审核为前端权限隐藏，非后端硬拦截；GetPricing/CheckPricing自动取价整体停用 |

## 5 Controller与DoAction端点表

**调用机制**：Controller继承`InitController<DTO>`（内置Add/Update/Delete/Audit等标准端点），自定义端点统一走`business.DoAction(actionName, entity)`——按action名称字符串反射路由到Business类对应方法。

### 5.1 申请单Controller（PUM007_PurRequestController，11个自定义端点）

| API端点 | DoAction路由 | 功能解读 |
|---------|--------------|----------|
| HandelSelectProd | fAction（动态） | 物料开窗后带出单位/类别/默认仓库/税率 |
| HandelSelectVendor | fAction（动态） | 供应商开窗后带出供应商货号/联系人/币别/账期 |
| GetSourceNo | "GetSourceNo" | 转单时的上游单据列表查询 |
| CheckBeforeSave | "CheckBeforeSave" | 保存前校验（前端失焦触发） |
| GetStockInvQty | "GetStockInvQty" | 按申请物料查当前可用库存 |
| GetPrePrice | fAction | 按物料查历史价/最近价给预估单价fPrice参考 |
| CollectDrawing | "Item\|\|AcquireDrawings" | 按明细行采集图纸文件 |
| GetHaveTransferOrder | "GetHaveTransferOrder" | 追溯"这行申请转成了哪些订单" |
| TransOrderQuery | "TransOrderQuery" | 可转订单的申请行列表 |
| TransferOrder | fAction | 申请→订单主转单入口 |
| TransferQuote | fAction="PurQuote" | 邀请供应商生成报价单 |

### 5.2 报价单Controller（PUM002_PurQuoteController，8个自定义端点）

| API端点 | DoAction路由 | 功能解读 |
|---------|--------------|----------|
| HandelSelectProd | "Item\|\|fProdCode" | 物料开窗后带出价格单位、供应商货号、采购周期 |
| GetAmt | "Item\|\|Amount" | 单价/税率/折扣的实时金额试算 |
| TransferPurPrice | "Item\|\|PurPriceCheck" 或 "Item\|\|PurPrice" | 转核价前校验重复段（PurPriceCheck）/真正执行转价（PurPrice），同一端点靠fAction区分两阶段 |
| GetExchange | "Mst\|\|Exchange" | 按币别+日期查汇率，未维护时返回201提示 |
| TransferQuote | "PurQuote" | 申请转报价暂存（TransPurQuoteTemp，见3.1） |
| CollectDrawing | "Item\|\|AcquireDrawings" | 采集图纸（与PUM007共用同一套图纸采集公共组件） |
| ImportPurQuote | "ImportQuote" | Excel导入询价单 |
| GetProdDataSource / GetCurrencyDataSource | "Item\|\|GetProdDataSource" / "Mst\|\|Currency" | 开窗数据源 |

### 5.3 核价单Controller（PUM003_PurPriceController，3个自定义端点）

| API端点 | DoAction路由 | 功能解读 |
|---------|--------------|----------|
| HandelSelectProd | fAction（动态） | 物料开窗带出价格单位（核价单没有采购周期字段） |
| GetAmt | "Item\|\|Amount" | 金额实时试算 |
| TransferOrder | "Item\|\|PurOrder" | 核价直接生成采购订单（RequestToOrder，见3.3） |

## 6 二开指南

| 需求 | 落点 | 状态 |
|------|------|------|
| 恢复十一要素自动取价 | 取消PUM004 L586/L3059两处注释 | **不建议直接做**——需先重新验证匹配逻辑与当前字段是否脱节 |
| 报价审核后自动禁用（反审核对称清理） | PUM002 UnAudit里补充fEnable=false回写 | 可做，当前是缺口 |
| 报价/核价反审核补硬校验 | Business层UnAudit方法内加状态判断 | 建议做（当前仅前端权限位控制） |
| 预测生成失败重试 | 申请Audit的事务外段加补偿任务 | 建议做（当前失败仅报msg无重试） |
| 衍生数据清理扩展 | 范式强制：审核生成什么，反审核删什么 | 必须成对 |
| 逗号分隔多值外键（fPrayItemIDRemark） | ⚠遗留设计——新表设计禁止模仿，用中间表 | 警示 |
| 报价家数硬校验（≥3家） | 报价转价Before切面加数量校验 | 建议做 |

**二开三条铁律**：①衍生数据成对清理；②事务边界明确（核心状态进事务、衍生联动放事务外）；③跨模块复用走ModuleLoader，不复制业务逻辑。

## 7 技术风险

| 风险 | 证据 | 建议 |
|------|------|------|
| 实体命名空间重复 | T_PuD_Purchase_Price_Item同时存在于Pu.PurPrice（70字段）与Pu.PuOrder（58字段） | 二开前用IDE"转到定义"确认实际生效的类，不要凭目录名猜测 |
| CHARINDEX多值关联性能 | fPrayItemIDRemark逗号分隔JOIN无法走索引 | 数据量大时改中间表；报表查询避免对此字段JOIN |
| 预测生成无事务保障 | 事务外调用存储过程，失败仅msg | 定时任务对账"已审核申请vs预测存在性" |
| 死代码误用风险 | GetPricing/CheckPricing方法体仍存在但调用已注释 | 二开时若看到这两个方法名不要假设它们在生效路径上 |
| 报价反审核不对称 | Audit会置fEnable=true，UnAudit无对称清理 | 反审核后人工核对fEnable状态是否仍符合预期 |

## 8 跨模块影响点

- **→ 采购订单（PUM004）**：核价单的价格/供应商/账期通过RequestToOrder一次性带出；GetPricing/CheckPricing两处死代码意味着订单模块当前**没有**"按十一要素实时校验/自动取价"的能力，订单侧文档需要明确写清这一点，不能延续旧表述。
- **→ 计划/预测（MRP、SDM008销售预测）**：申请审核触发SDM_CreateFcstSO_PurRequest生成预测，反审核级联删除——这条链路是采购需求反哺计划池的入口之一。
- **→ 图纸/文件系统**：报价单与申请单共用同一套图纸采集组件（CollecDrawingCommon），采集路径依赖系统参数ChartFileFromPath/PuchaseChartFileToPath，缺失时直接报错拦截。
- **→ 汇率/币别体系**：报价单的GetExchange端点直连汇率表，币别缺失当月汇率会阻断报价录入。

*对应《全局精髓与模块关联册》设计范式条目：Actions生命周期与"状态写死"反模式 / 前端权限与后端校验的边界 / 死代码识别方法（调用点是否被注释）（采购链收尾时录入）。*

## 附录 三张单据字段速查表（实体直提取）

**申请单主表 PurRequest（T_PUD_Purchase_Request，68字段，节选）**：fPrayBillID申请单ID｜fPrBillCode申请单号｜fPrayDate申请日期｜fBukrs公司｜fPlantID申请工厂｜fRequestBuyerID需求人员｜fDepartID申请部门｜fSourceNo来源单号｜fPRSrcType申请来源｜fPuTypID采购业务类型｜fIsSalesOrder/fIsProject/fIsSample三布尔标记｜fIsWw是否委外｜fIsPricing是否取价｜fBuyerID采购员｜fTotalQty/fTotalAmt汇总｜fStatusCode/fCommitCode/fCloseCode三态｜fOrderAffirm确认标志｜fIsInValid作废组

**申请明细 PurRequestItem（T_PUD_Purchase_Request_Item，90+字段，节选）**：fPrayItemID明细ID｜fProdID/fProdCode等物料六件套｜fQty/fBaseQty数量｜fPrice预估单价｜fAmt预估金额｜fAccumulateQty累计订货数量｜fSuggestVdrID建议供应商｜fRequestDate/fDelDate需求/交货日期｜fPlanOrderID/fPlanOrderNo（MRP外键）｜fBomID/fVersion/fDesignVersion｜fOrderAffirm｜fCloseCode/fIsInValid

**报价单主表 PurQuoteMst（T_PUD_Purchase_Quote，60字段，节选）**：fPuQuoteID/fPuQuoteNo｜fDate/fEndDate（报价截止日，必填）｜fVdrID供应商｜fBuyerID采购员｜fTermsCode付款条件｜fCurrCode/fCurrRate币别汇率｜fIsTurnPrice已转核价标记｜fEnable启用组｜fSourceNo来源

**报价明细 PurQuoteItem（40+字段，节选）**：与核价明细同构（物料/供应商货号/阶梯区间fQtyF-T/价格三层/税率/折扣/金额组）+ fPrayItemIDRemark（逗号分隔多申请行）+ fIsTurnPrice行级已转标记

**核价主表 T_PuD_Purchase_Price（44字段，节选）**：fPuPriceID/fPuPriceNo｜fDate｜fBukrs公司｜fPPSrcType来源｜fVdrID供应商｜fBuyerID采购员｜fTaxRate税率｜标准状态组+fEnable启用组

**核价明细 T_PuD_Purchase_Price_Item（Pu.PurPrice目录版，70字段，节选，以此为准见第1.5节说明）**：fRecordID行ID｜fProdID/fProdCode物料｜fVdrID供应商｜fQtyF/fQtyT阶梯区间｜fNetPrice/fPrice/fPricePer价格三层｜fTaxRate/fTaxCode税率｜fDisRate折扣率｜fBegDate/fEndDate有效期｜fSalePrice/fProfitRate参考销售价/毛利率｜fEndVendor/fEndCust渠道限定｜fCustID/fRefProdCode客户料号维度｜fSourceNo/fSourceSeq来源单号/行号｜fEnable/fEnableID/fEnableNa/fEnableDate行级启用组

---

*开发实现册结束。后续单册：到货+收料+退货暂估（A/B双册）→ 对账开票与结算 → 委外采购 → ……全部完成后统一更新《全局精髓与模块关联册》。*
