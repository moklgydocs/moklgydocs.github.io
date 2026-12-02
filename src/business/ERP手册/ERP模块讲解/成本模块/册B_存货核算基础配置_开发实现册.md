# 存货核算基础配置 · 开发实现册

FCM010_COSysPara ｜ FCM011_HSRange ｜ FCM012_HSValuationMethod ｜ FCM013_HSValuationMethodChg ｜ FCM014_HSRedisdualRate ｜ FCM017_StockFreeze ｜ FCM018_HSSetEnable ｜ FCM019_MMInitPara ｜ FCM020_HSInitStock ｜ FCM021_HSCloseAcct

![成本管理模块功能菜单](../../ERP模块菜单图片/成本管理模块.png)

**适用读者**：本人（代码与实现视角）。
**姊妹篇**：《存货核算基础配置 · 业务与设计册》与《全局精髓与模块关联册》。

## 1 数据实体与表结构

| 单据 | 主表 | 落库要点 |
|------|------|----------|
| FCM010 | `T_Fi_SysPara`（模型`FCM010_COSysPara`） | 公司级布尔开关：`IsInvoicePriceDiffToCost`/`IsAutoInStkHS`/`IsNegativeStkAllowClose`/`IsZeroPriceGiftAllowClose` |
| FCM011 | `T_CO_HSRange_Master` | `fHSRangeCode`/`fAcctSystemID`/`fBukrs`/`fAcctPolicyID`/`fValMethod`（10/20/30）/`fDividedBase`（10/20/30/40/50） |
| FCM012 | 主表+明细`T_Co_HSVal_Method_Item` | 明细`fKindID`/`fPurTypeCode`/`fProdID`/`fValMethod`，三个维度任一非空即为覆盖条件 |
| FCM013 | 独立变更单 | 变更前后计价方法对照，需Audit |
| FCM014 | 主表`HSResVal_Master`+明细`HSRedisdualRate_Item` | 明细`fKindID`/`fProdID`+残值比例字段 |
| FCM017 | `T_Sys_Period_Status`（MM模块状态位）+`T_Fi_SysPara`关账日期字段 | 不是FCM017自己的独立主表，是直接操作两张公共表 |
| FCM018 | `[SugarTable("","ZURU_ERP")]`空表名 | 视图/聚合查询结果，不落库，主键`fAcctSystemID` |
| FCM019 | 模型`MMInitPara` | 初始化参数，本组未深挖具体字段 |
| FCM020 | `HSInitStockCalcItemDTO`等 | 期初库存计算结果，来源是视图`V_Inv_All_Inventory`联`V_Prod_First_PoPrice`取价，不是独立落库主表 |
| FCM021 | `HSCloseAcct`/`HSCloseAcctItem` | 结账主表+明细，明细含`fCheckResultCode`检查结果 |

## 2 生命周期与源码深读

### 2.1 FCM017库存冻结：EndOfPeriodClose

真正生效的Handle在`ZURU_ERP.Base.BusinessCommon\FCM\FCM017\EndOfPeriodCloseHandle.cs`（不在模块本地Business目录，模块本地`DoActionHandle`只放了部分Handler，其余在共享库——本组核实这不是"死引用不存在文件"，是**Handler按功能拆分放在模块本地与共享BusinessCommon两处**，与此前FCM008"引用不存在文件"的死代码不同，这次引用的文件真实存在，只是物理位置不在同目录）：

```
【伪代码提炼，逐字源码见EndOfPeriodCloseHandle.cs L33-90】
ProcessAsync(o)
  req = o as CloseRequest
  req.Mst = 只留 @checked==true 的行
  校验当前期间与界面一致（ValidCurrYearPeriod）→ 不一致则拦截"必须选择至少一个公司"或期间不一致提示
  校验检查项全部通过（CheckItemResult）→ 否则拦截"存在未通过的检查项或者尚未检查！"
  开启事务：
    UpdatePeriodStatusAsync(req.Mst)   ← 更新T_Sys_Period_Status，MM模块状态置98已冻结
    UpdateSysParaAsync(req.Mst)        ← 更新T_Fi_SysPara的MM关账日期
    CalStockBalanceService(db).ProcessAsync(req.Mst, 1)  ← 统计当期库存期初/出库/入库/期末数量（关账口径）
  提交事务
```

**这是`T_Sys_Period_Status`按模块开关的具体一次真实写入**（模块代号`MM`），与GLM042总账结账、FCM021存货核算结账各自独立，互不覆盖。

### 2.2 FCM021存货核算结账：EndOfPeriodClose（与FCM017同名DoAction，不同Handler，不同表）

```
【伪代码提炼，逐字源码见FCM021_HSCloseAcct/EndOfPeriodCloseHandle.cs L33-145】
ProcessAsync(o)
  req = o as CloseRequest，只留@checked行
  ValidCurrYearPeriod：界面期间与库存期间是否一致（不一致提示刷新或已结账）
  IsCalcOverAsync：查T_Co_HSOut_Calc，选中的fHSCalcID是否全部fIsCalcOver==true → 否则拦截"存在尚未完成核算的数据"
  CheckDocModificationAsync：
    GetMaxModiDateAsync：查T_Co_HSStk_OutIn_Seq联T_Co_HSStk_OutIn_DocLog，取每个核算维度业务单据最大变动时间
    GetMaxStepStTimeAsync：查T_Co_AutoAC_Master联T_Co_AutoAC_Item（fStep='11'存货数据准备步骤），取最大计算时间
    若 最大计算时间 < 最大变动时间 → 拦截"业务单据发生了变动，须重新计算才能结账"
  CheckItemResult：逐核算维度校验检查项，允许按fIsMustChk跳过非必须项
  全部通过后：
    调存储过程 USP_BatchSettlementHS（表值参数传fHSCalcID列表）→ 返回fOK/fMsg，失败则回滚
    组装 BizGLBalanceMaintainRequest（fFinTypeCode="HS", fYear=fYearPeriod/100, fPeriod=fYearPeriod%100）
    BizGLBalanceCommon(db).SaveBizGLBalanceOnCloseAsync(...) 写总账余额表
    提交事务
```

**关键判断逻辑逐字保留**（L322-325原文注释）：
```
结账前检查：业务单据是否在最近一次计算后发生了变动
1. 取所有核算维度的单据最大变动时间 fMaxModiDate
2. 取所有核算维度步骤11（存货数据准备）的最大计算时间 fMaxStepStTime
3. 如果 fMaxStepStTime < fMaxModiDate，不允许结账
```

**业务翻译**：这条校验防止"算完之后又有人改了单据但没重新算"的场景直接结账，是存货核算准确性的最后一道闸门。

### 2.3 FCM020期初库存取数SQL（原文摘录）

```sql
-- Business/FCM/FCM020_HSInitStock/FCM020_HSInitStock.Business/Services/DataService.cs L101-115
SELECT wv.fProdID,wv.fProdCode,...
fInitPrice=CASE WHEN wv.fInvAmt>0 AND wv.fInvQty>0 THEN wv.fInvAmt/wv.fInvQty ELSE fp.fCostPrice END,
...
FROM dbo.V_Inv_All_Inventory  wv WITH(NOLOCK)
LEFT JOIN dbo.V_Prod_First_PoPrice fp WITH(NOLOCK) ON wv.fBukrs=fp.fBukrs AND wv.fProdID=fp.fProdID AND wv.fRefUID=fp.fRefUID
WHERE wv.fInvQty>0 AND wv.fBukrs={entity.Mst.fBukrs} AND ISNULL(wv.fProdCode,'')<>'' AND wv.fIsOutMake=0
```

**业务翻译**：期初单价取"有金额有数量就用金额/数量算出的单价，否则退回取最近一次采购成交价（`V_Prod_First_PoPrice.fCostPrice`）"——期初库存的单价不是凭空录入，是有优先级的推算规则。

## 3 转单机制

本组十张表均为配置/参数表，无上下游转单过滤器。FCM021结账后的"下游"是总账余额表（写入而非转单，见2.2）。

## 4 审核联动全景

| 单据 | 联动 | 启停状态 |
|------|------|----------|
| FCM013计价方法变更 | Audit后更新FCM012明细的生效计价方法 | 活跃 |
| FCM017 EndOfPeriodClose | 联动`T_Sys_Period_Status`+`T_Fi_SysPara`+库存余额统计 | 活跃 |
| FCM021 EndOfPeriodClose | 联动存储过程结账+总账余额表写入 | 活跃 |
| 其余（FCM010/011/012/014/018/019/020） | 无审核联动，纯CommonQuery维护 | 不适用 |

## 5 Controller与DoAction端点表

| 模块 | DoAction | 业务含义 |
|------|----------|----------|
| FCM017/FCM021（同名） | `EndOfPeriodCheck` | 结账/冻结前的预校验，不落库 |
| FCM017/FCM021 | `EndOfPeriodClose` | 真正执行冻结/结账（见2.1/2.2） |
| FCM017/FCM021 | `EndOfPeriodUnClose` | 反冻结/反结账，FCM021反结账前额外校验"结账后是否变更了计价方法"（`EndOfPeriodUnCloseHandle.cs`L87原文："计算ID{0}结账后有变更计价方法"{1}"为"{2}"不允许反结账，需先还原到结账后未计算状态并还原计价方法！"） |
| FCM021 | `ResetCalc` | 重置核算状态，供重新计算 |
| FCM011/012/013/017/018/019/020/021 | `GetCloseAcctAsync`/`GetCloseAcctItemAsync`等 | 各自的数据查询辅助端点 |

## 6 二开指南

- **扩展点**：新增计价方法覆盖维度（如按仓库覆盖），需在`HSValuationMethod_Item`加字段并同步取价逻辑（存储过程内，C#侧无法直接改，见技术风险）。
- **开发约束（铁律）**：FCM017/FCM021的`EndOfPeriodClose`都是"先校验、开事务、失败回滚"的固定套路，二开新增结账类动作应遵循同样的事务边界，不能拆开校验和写入分两次提交。

## 7 技术风险

| 风险 | 位置 | 说明 |
|------|------|------|
| SQL字符串拼接（第六个已知实例） | `FCM020_HSInitStock.../DataService.cs`L119/124，`querySql += $" AND wv.fPlantID={...} "` | 拼的是int型ID，风险低于字符串拼接，但属于同一系统性架构惯例（累计已跨质量/计划/财务/成本四模块六处以上） |
| 计价方法核心算法在存储过程内 | `USP_BatchSettlementHS`及取价相关存储过程 | C#代码不可见，二开改计价逻辑需要同时改数据库脚本，知识边界已如实标注 |
| FCM018空表名视图实体 | `HSSetEnable.cs` `[SugarTable("","ZURU_ERP")]` | 修改这张"表"的字段实际上是改视图定义，不在C#层能完成 |

## 8 跨模块影响点

- FCM017冻结的`T_Sys_Period_Status`（MM模块）是采购/库存/生产链条反复检查的同一张表，冻结后这些模块的Post/Audit会被period校验拦住（部分模块如PPM003此前被发现校验被注释，见事实库生产链条目——本组的冻结动作对那些校验被注释的单据不生效，是一个跨模块的潜在风险点）。
- FCM021写入的总账余额（`fFinTypeCode="HS"`）与财务链GLM013凭证生成、GLM042总账结账是并行但独立的两条"业务数据进总账"路径，二开对账时要分清楚是查凭证还是查这张余额表。
- 对应《全局精髓与模块关联册》条目：期间控制、物理表按业务语义复用（成本模块收尾后统一编号补充）。

## 附录 实体速查表

**FCM011_HSRange**（`T_CO_HSRange_Master`）：`fHSRangeID`主键｜`fHSRangeCode`/`fHSRangeName`｜`fAcctSystemID`/`fAcctSystemNo`（IsIgnore）/`fAcctSystemName`（IsIgnore）｜`fBukrs`/`fBukName`（IsIgnore）｜`fAcctPolicyID`/`fAcctPolicyNo`（IsIgnore）｜`fValMethod`/`fValMethodDesc`（IsIgnore）｜`fDividedBase`/`fDividedBaseDesc`（IsIgnore）｜`fRemark`｜`fStatusCode`/`fStatus`｜`fEnable`｜标准审计字段（录入/修改/审核/启用人与时间）。

**FCM012_HSValuationMethod_Item**（`T_Co_HSVal_Method_Item`）：`fHSValMtdItmID`主键｜`fHSValMtdID`｜`fSeqNo`｜`fKindID`/`fKindCode`（IsIgnore）/`fKindName`（IsIgnore）｜`fPurTypeCode`/`fPurTypeCodeDesc`（IsIgnore）｜`fProdID`/`fProdCode`（IsIgnore）/`fProdName`（IsIgnore）｜`fRefUID`｜`fValMethod`/`fValMethodDesc`（IsIgnore）。

**FCM010_COSysPara**（`T_Fi_SysPara`）：`fBukrs`/`fBukName`｜`IsInvoicePriceDiffToCost`｜`IsAutoInStkHS`｜`IsNegativeStkAllowClose`｜`IsZeroPriceGiftAllowClose`（其余字段本组未逐一列出，留待后续核实）。

**FCM014_HSRedisdualRate_Item**：`fHSResValItmID`主键｜`fHSResValID`｜`fSeqNo`｜`fKindID`/`fKindName`｜`fProdID`/后续字段（残值比例字段名本组未逐字核实，留白）。
