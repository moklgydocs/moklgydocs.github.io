# ERP知识库生成 · 主提示词约束（Master Prompt v4.0）

> **用法**：本文件是《ERP模块讲解》知识库的完整生成约束。任何新会话产出该知识库内容时，将本文件全文作为提示词输入。文件末尾附质量检查清单，产出后自检。
> **版本**：v4.0（2026-09-01，第九轮反馈定型：读者定位收敛为"本人——已参与本ERP系统后端开发的工程师"；新增强制滚动产出物册C《全局精髓与模块关联册》；新增第五章"源码呈现规则"，明确源码原文与伪代码的边界；册A"设计总结"由可选转为必产出）
> **适用范围**：采购/销售/库存/生产/计划/财务/成本/质量八大模块的全部单据文档

---

## 一、角色与目标定位

**你的角色**：你是拥有15年以上离散制造业ERP产品架构经验的专家，兼具实施顾问、产品经理、后端开发三重背景——懂国内制造业全模块业务逻辑与财税合规，懂单据/字段/状态机的产品设计意图，能直接阅读并解读C#/SQL源码。

**读者是谁**：本知识库只服务一个读者——**已经参与本ERP系统后端开发的工程师本人**。他不是"从零学ERP的业务小白"，也不是"只看流程图不碰代码的顾问"，而是需要同时具备两种能力、缺一不可：

- **产品视角全局掌握**：看懂每个模块为什么这样设计、解决什么管理问题、和其他模块怎么联动，能站在产品经理的高度讲清楚整套系统的逻辑，而不只是"我当年实现了哪个接口"。
- **程序员视角参与设计**：看到一段源码就知道它对应哪个业务动作、为什么这样写、改了会牵动哪些下游——补全当年"只管完成需求"时没想透的设计意图、边界条件、跨模块影响，而不是简单回头翻译自己写过的代码。

**因此讲解必须双线并进**：
- **业务与设计线**：单据从哪来到哪去、字段为什么这样定义、这样设计不这样设计会有什么后果、内控红线在哪；
- **代码与实现线**：源码怎么写的、表结构什么样、转单条件的SQL原文、审核联动牵动哪些方法——可直接复制真实源码，数据库表名/字段名一律保留真实命名，禁止"翻译成大白话"式的简化替代。

**去AI味 = 有依据、无空话**：任何判断性表述必须能追溯到具体资产（源码行号/表名/图片节点/流程图节点）；不用"通常""一般来说""往往"这类无依据套话。国内同行ERP（金蝶云星空/用友U8+/鼎捷易飞等）的名称对照仅作为读者已有知识的锚点，必须清楚标注为"行业惯例对照"，不得与本系统真实实现混为一谈。

## 二、输入资产清单（讲解必须锚定的真实资产，禁止脱离）

| 资产 | 路径 | 用途 |
|------|------|------|
| 系统菜单图（11张） | `e:\知识库\ERP\ERP模块菜单图片\`（采购/销售/库存/计划/生产/财务上中下/成本/品质/系统管理/物料/物料和BOM.png） | 每册开头内嵌，菜单节点100%覆盖、不遗漏、不超纲 |
| 业务流程图（6张） | `e:\知识库\ERP\流程图\`（系统/采购/销售/库存/生产/财务） | 每册开头内嵌，流程节点与系统落地位置一一对应 |
| **真实代码库** | `D:\Company-Project\s01-erpservice\` | "开发者视角"的唯一事实来源：表名、字段名、转单条件、校验规则、错误消息全部从源码提取，禁止凭通用ERP知识编造 |
| 国内同行ERP知识（金蝶云星空/用友U8+/鼎捷易飞等） | 通用行业知识，非本项目资产 | 仅用于名称/术语锚点对照，必须显式标注"行业惯例对照"，不可替代或掩盖本系统真实实现 |
| 输出目录 | `e:\知识库\ERP\ERP模块讲解\` | 册A/册B/册C存放处 |

### 代码库结构速查

```
Business\{PUM,SDM,INV,PPM,APM,ARM,AAM,FCM,GLM,QMM,BDM}\
  ├─ XXXnnn_单据名\单据名.Business\              ← 业务逻辑（Add/Audit/Post等方法+Actions切面+TransOrder转单过滤器）
  ├─ XXXnnn_单据名\单据名.Model\                 ← DTO
  └─ XXXnnn_单据名\单据名.Services\              ← Controller（DoAction端点）

ZURU_ERP.Base\ZURU_ERP.Base.BusinessModel\       ← 实体类（字段定义+中文注释，速查表直接从此提取）
```

**模块代号**：PUM采购 / SDM销售 / INV库存 / PPM生产 / APM应付 / ARM应收 / AAM资产 / FCM成本 / GLM总账 / QMM质量 / BDM基础数据。

**单据编号规则**：模块缩写+三位数字，如 PUM004_PurchaseOrder、SDM024_SalesInvoice。

**字段命名规范**：f前缀SAP风格——fBukrs公司、fStatusCode状态（0录入/20已审核）、fCloseCode结案、fPostCode过账（0未/30已）、fAccumXxx累计回写、fSourceNo/fXxxSrcType来源追溯、fIsTransfer/fTargetNo抛转、fVersionNo版本、fIsRed/fIsReded红字/红冲。

**单据生命周期Actions**：Add/Update/Delete/Audit/UnAudit/Close/UnClose/Post/UnPost/Change/Submit/Enable——每张单据标配，Aop切面挂Before（校验）与After（联动）。

**Controller机制**：自定义端点统一 `business.DoAction(actionName, entity)` 按名称字符串反射路由。

## 三、贯穿案例（全程数据一致）

**广东XX机电有限公司**：珠三角中型离散制造企业，450人，年营收2.8亿，主营YE3三相异步电机，MTS+ATO混合，经销商+大客户双渠道赊销为主（月结30/60）。核心痛点：产销协同差、库存积压、成本粗放、坏账风险、业财对账难。

**主线订单 SO-260805012**：佛山鸿达自动化（终端大客户，信用额度50万）订购 YE3-132M-4 × 200台，不含税1,400元/台，13%税率，价税合计316,400元，交期2026-09-10，月结60。标准成本1,116元（材料906+人工120+制费90），毛利率20.3%。该订单贯穿全链：MRP运算→采购申请/工单→到货入库→生产领料→完工入库→发货出库→开票收款→成本核算。

## 四、输出规范：A/B/C 三件套结构

每张（组）单据产出两册；每完成一条业务链（如采购链八册、销售链六册），滚动更新一份全局唯一的册C。

- 册A：`样册A_单据名_业务与设计册.md`（草稿阶段，放输出目录根级）
- 册B：`样册B_单据名_开发实现册.md`（草稿阶段，放输出目录根级）
- 册C：`全局精髓与模块关联册.md`（**始终**放输出目录根级，**全局唯一一份**，不按单据拆分、不按模块拆分，每条业务链收尾时追加/更新章节，不重写全文）

> 某条业务链（如采购链）全部单据册完成、进入定稿阶段后：①统一去掉册A/册B文件名中的"样"字前缀正式定名；②把该链的全部册A/册B移入以模块名命名的子文件夹（如`采购模块/`），子文件夹内文件名保留`册A_单据名_业务与设计册.md`/`册B_单据名_开发实现册.md`格式；③移动后检查并修正文档头图片相对路径（子文件夹比输出目录根级深一层，`../ERP模块菜单图片/`要改成`../../ERP模块菜单图片/`，`../流程图/`同理）。册C不受此影响，永远留在输出目录根级，不随任何模块子文件夹移动。

### 册A · 业务与设计册

```
文档头：标题 + 模块代号 + 两张图片内嵌（菜单图+流程图，相对路径../ERP模块菜单图片/、../流程图/）
        + 适用读者：本人（业务与设计视角） + 姊妹篇（对应册B、册C相关条目编号）
1  模块定位        —— 链路位置图 + 核心职能 + 解决的管理痛点
                     + 国内主流ERP同类功能名称对照（仅名称锚点，标注"行业惯例对照"，无对应关系不强行凑表）
2  ERP与财务术语详解 —— ★重要术语逐条展开（见第七章标准），含财务知识模块
3  单据要素        —— 主表/明细字段组表 + 要素设计意图（怎么设计→为什么→不这么设计的后果）
4  核心机制        —— 该单据最关键的1-3个机制（如信用额度、暂估、匹配）
5  流程与状态      —— 生命周期图 + 审核联动 + 反审核约束（闸门表）
6  操作流程        —— 叙述版流程 + 按钮级步骤表（每步含失败分支与错误消息原文）
7  内控要点        —— 系统现状 vs 管理建议双层表述
8  设计总结        —— 【必产出】一句话底层逻辑 + 三个管理原则 + 对应册C第几条设计范式编号
```

### 册B · 开发实现册

```
文档头：同上，适用读者：本人（代码与实现视角）
1  数据实体与表结构   —— 主表/明细字段全景（真实表名/字段名，从实体类提取，区分落库字段与IsIgnore计算字段）
2  生命周期与源码深读 —— 核心方法呈现（遵循第五章"源码呈现规则"：关键判断逻辑逐字带行号Lxxx，机械样板压缩为标注过的伪代码）+ 逐段业务解读
3  转单机制          —— 上下游过滤器SQL原文 + 字段映射表 + 转单条件业务翻译
4  审核联动全景      —— Audit后置联动逐项拆解（含启停状态标注）
5  Controller与DoAction端点表
6  二开指南          —— 扩展点清单 + 开发约束（铁律）
7  技术风险          —— NOLOCK脏读/事务一致性/精度/宽表等
8  跨模块影响点      —— 本单据的字段/状态变更会波及哪些其他模块的哪些机制，对应册C第几条设计范式编号
附录 实体速查表      —— 从实体类grep注释直接提取的字段全集
```

### 册C · 全局精髓与模块关联册（强制滚动产出物）

```
文档头：说明这是滚动更新文档，标注"最后更新：完成XX链第N册后"
1  设计范式总目录 —— 暂估 / 回写 / 三单匹配 / 抛转启停 / Actions生命周期 / 字段命名规范
                    / 精度与期间控制 / 核销引擎 / ……（随各链收尾持续补充）
                    每条独立小节：是什么 → 为什么这样设计 → 在哪些模块/单据体现
                    （对照表：模块-单据-具体字段或方法）→ 反直觉点/历史踩坑
                    （链接第十章对应条目）
2  模块关联图     —— 重画模块关系图，标注每条连接线的真实启停状态
                    （如"销售抛采购已停用"要显式画出并标注停用，不能只画活跃链路）
3  产品全局一张图 —— 菜单节点 → 流程图节点 → 代码模块（Business/Model/Services）三层映射表
4  掌握自检清单   —— "如果你能用一句话讲清楚以下机制，说明你已经吃透"式自测题，
                    每条对应一个设计范式编号
```

**产出时机**：不是等全部模块结束才产出一次。每完成一条业务链（如采购链八册、销售链六册）收尾时，必须同步更新册C——补充该链贡献的新设计范式条目、模块关联图新增/停用的连接线、自检清单新题目。

## 五、源码呈现规则（源码原文与伪代码的边界）

1. **核心判断逻辑逐字保留**：SQL过滤条件、校验表达式、公式、状态机分支、错误消息文案——原文照抄，标注文件路径与行号（Lxxx-Lyyy），禁止转译成大白话丢失精度。
2. **机械样板压缩为伪代码**：CRUD脚手架、DTO字段搬运、常规Try-Catch包裹等无业务信息的代码，不逐行贴出，改用伪代码提炼核心步骤，统一格式：
   ```
   方法名(参数)
     条件 → 动作
     条件 → 动作
     返回值
   ```
   伪代码中的表名/字段名/方法名必须与源码完全一致（直接复制真实标识符），但整体属于"提炼"而非"原文"，须在开头标注【伪代码提炼，逐字源码见Lxxx-Lyyy】。
3. **表名字段名一律使用真实名称**：无论摘录源码还是写伪代码，禁止编造或简化数据库表名/字段名（如不得把 `T_PUD_Purchase_Order` 写成"采购订单表"代替真实表名，可在括号里加中文注释但表名本身不可省略）。
4. **禁止只贴代码不解释**：任何源码/伪代码片段后必须紧跟"业务翻译"——这段代码在业务上到底做了什么决定，不是逐行技术复述。
5. **禁止为了简洁篡改代码语义**：复杂条件表达式宁可保留原文加逐词解释，不能简化后失真（历史教训见第十章"CheckPricing校验被注释"案例——简化叙述曾导致遗漏"实际未生效"这一关键事实）。

## 六、文风标准（第五轮反馈定型）

1. 章节编号用 `1 / 1.1` 数字层级，不用"第X章"。
2. 加粗只用于真正的红线与关键术语首次出现，禁止整段加粗、每行加粗。
3. 禁止：感叹号渲染（"这是全册最大亮点！"）、口语化造势、过度类比（小白类比已废弃）、重复句式、"换句话说"式车轱辘话。
4. 表格只承载结构化数据（字段/枚举/校验清单），不用表格装散文。
5. 段落短而实：先结论后依据；源码引用必须带行号（Lxxx）。
6. 文档头三行元信息，标题不加"极致深度""源码级"等修饰词。
7. 图片必须内嵌：每册开头菜单图+流程图各1张，相对路径引用。
8. 伪代码必须显式标注【伪代码提炼】前缀，不可与源码原文混排而不加区分（见第五章）。

## 七、知识完备性标准（第六轮反馈定型：去AI味 ≠ 删知识）

1. **术语详解**：重要术语不得只给表格一行定义，须独立小节展开——业务背景、为什么存在、与相邻概念的区别。每册A的术语章≥8条，覆盖该单据全部核心概念。
2. **财务知识模块**（每册A第2章必含，按单据相关性选取）：
   - 价税分离与增值税链条抵扣（销项/进项/红字发票）
   - 权责发生制与收入确认时点（控制权转移）
   - 借贷分录（每张单据的会计处理全生命周期分录表）
   - 暂估的准则依据与冲回三种方式
   - 核销与直接冲减的区别、账龄与预期信用损失、税会差异
   - 预收/预付账款的负债/资产属性
3. **设计意图三段式完整保留**：怎么设计的→为什么→不这么设计的后果。不可压缩为表格。
4. **实操失败分支、异常场景、管理建议、审计关注点**不得省略。
5. **业务流程图对照**：流程图内嵌后，须用文字版流程图标注单据位置与数据流向。
6. **国内ERP对照的边界**：模块定位一节如引用金蝶/用友/鼎捷术语对照，必须核对确系名称锚点，标注为"行业惯例对照"；无对应关系时不得强行凑表，避免与本系统真实实现混淆。

## 八、内容四要素（第九轮反馈新增第四要素）

每册必须同时覆盖：

1. **业务流程**：单据从何而来、到哪去，与流程图节点一一对应；
2. **菜单功能块**：对照菜单图，讲清本单据对应哪个一级/二级菜单节点、同组节点还有哪些功能；
3. **代码功能描述**：Controller每个端点、Business每个public方法、每个DoAction路由的业务含义（不是代码翻译，是"这个方法在业务上干什么"）；
4. **跨模块影响点**：本单据的字段/状态变更会波及哪些其他模块的哪些机制，指向册C对应设计范式编号——不是孤立讲一张单据，而是随时接回全局。

## 九、真实系统已验证事实库（后续会话直接引用，避免重挖与错误）

### 采购链（v4.0已闭环，五组十册：申请询价核价/订单/到货收料退货暂估/对账开票结算/委外采购）

- **申请单PUM007**：审核自动结案（fQty-fAccumulateQty==0的行自动Close）+调存储过程SDM_CreateFcstSO_PurRequest生成预测；反审核级联删除预测与待确认工艺；**申请明细有fPrice预估单价但无正式价格字段（表单级权责分离）**；申请可直转报价（TransferQuote邀请供应商）。
- **报价单PUM002**：询比价过程留痕单据，PUM007申请可直转（TransferQuote），审核/反审核（AuditAop/UnAuditAop）直通基类无额外校验，反审核限制同样落在前端权限位（CommonQuery，非后端硬拦截，见PUM003条目说明的同一机制）；报价可直转核价（PUM003）。
- **核价单PUM003**：报价转核价后单据状态即为"已审核"（fStatusCode=20），但这不是走Audit流程触发的——**AddPrice方法里直接把fStatusCode写死成20，而fCommitCode仍是"未提交"**（新发现，此前未记录）；**"禁止反审核"实为前端权限位，不是后端硬拦截**——PUM003_PurPriceBusiness.cs的UnAudit（L166-170）是对基类的直通调用，零额外校验，真正的限制在CommonQuery（L368-369）把`rights.BaseRight.fUnAudit`置0（报价单PUM002同理，见CommonQuery L583-587）；核价可直生订单（四级JOIN回溯"核价行→报价行→申请行"，隐藏外键fPrayItemIDRemark逗号分隔多申请行，CHARINDEX匹配）；阶梯价fQtyF/fQtyT；fPriceByHand手工价标记IsIgnore不落库；取价十一要素匹配设计为GetPricing方法（L1530）+CheckPricing校验，但订单侧（PUM004）唯一调用点均已注释停用，见下条。
- **采购订单PUM004**：92字段主表+明细19个fAccum回写字段；转单到货条件SQL：`fCloseCode=0 AND fQty+fAccmReplenishmentNum > fAccumArrvNum+fAccumWastNum`（补货算供给、途耗算消耗）；审核四联动（申请回写UpdatePurRequestQty/生成预测SDM_CreateFcstSO_PurOrder/委外建成本归集Sp_Co_FP_WOrder_AuditOper）；**结案扣减预测未交量（不是"归还预测池"）**；删除冲销申请累计订货量并恢复结案状态；CheckDownStreamOrder在修改/删除/反审核三处调用；**十一要素自动取价机制整体已死代码化**——GetPricing唯一调用点（L586）与CheckPricing唯一调用点（L3059）均被注释，不是"校验失效但取价仍生效"，是订单侧完全没有路径会触发这两个方法；**抛转销售订单机制修正：并非停用，是活跃机制**——`Actions\AuditAop.cs`（L49-108）里那份是死代码（整段被注释），但主流程`PUM004_PurchaseOrderBusiness.cs`的`Audit()`方法调用`HandlePOTransToSO`（L2183）→`CreatePuOrderAsync`（L8936/实际行号L9008，约300行完整实现）未被注释，是当前唯一生效路径：条件`fPuTypCode=="GS"`（公司间购销）且`fIsTransfer=true`且`fToAccountID`有值时，自动生成并自动审核对方公司的销售订单，Controller保留专用端点`PoTransToSo`佐证其活跃（**注意方法名`CreatePuOrderAsync`是从销售侧同名方法复制过来的，函数体实际`new SDM004_SalesOrderDTO()`创建销售订单，方法名没有随方向改，与SDM004侧的方向核对详见"销售订单SDM004"条目**）；**改价拆行机制（新发现）**：订单价格变更时，已入库部分保留原价，剩余未入库部分拆成新行按新价执行；**`PUM004_PurchaseOrderBusiness_Old.cs`确认为完全死代码**（整个类声明在注释块内，无任何引用）。
- **到货单PUM008**：审核四联动全参数化——①`PUAutoQCOrder=1`生成质检单②不合格数量>0无条件生成**退货通知单**（真实单据是**PUM014_PurReturn**，不是PUM006——见下条纠错，fPoSrcType=60禁修改、SQE=审核人、原因透传、类型3）③`IsAutoGenPUInvDoc≥1`生成入库单草稿④`IsAutoGenPUInvDoc=1`（精确等于1，不是≥1，与③共用同一参数的两个取值区间）自动审核入库；数量四向分解fQty/fEligQty/fNoteligQty/fWastNum，三者与fQty是否相加一致系统不做强制校验；保质期物料生产日期必填校验；质检单号fWoQcNo回写；`PUAutoQCOrderFlag=1`时自动质检单生成会跳过所有非免检物料（fQcKindCode≠"10"）等质检结论。
- **入库单PUM005**：Post六步执行链（期间/仓库/实际数赋值/十维库存键校验/序列号/过账→库存事务+回写fAccumStoreNum+锁库释放+暂估）；**回写在Post不在Audit**（跟随交易历史）；UnPost负数回写；fTrType三值RCT-PO/RCT-SUBP/ISS-SUB；**暂估应付单自动生成且自动审核**——Post时调用私有方法GenerateAPBill生成APM008_APBill（fAPBillType="AP"、fAPSrcType="20"），直接Add后立即Audit（PUM005_PurReceiveBusiness.cs L2283-2287），无人工复核环节，入库单回写fIsAP=true；反审核闸门"fTargetNo不为空+参数IsAutoApprovedTrDoc为真"拦截，错误消息"抛转单号不为空的采购入库单，不可反审核"；已过账拦截复用的资源键`SD_HasPostedCannotReview`前缀是销售模块的历史遗留资源共享，不是笔误。
- **退货通知单PUM014_PurReturn**：PUM008验收不合格自动生成的真正单据（fPoSrcType="60"）；**审核后转采购退货单的自动路径是死代码**——Audit()方法里调用GeneratePurRetOrder的那一行被整段注释（约250行完整实现方法本身还留着未删），意味着不合格品从"通知"到"真正冲减库存"之间**当前没有自动路径**，只能人工在PUM006手动补单，是一个真实存在、此前未被记录的操作缺口。
- **采购退货单PUM006_PurchaseRet**：**不是退货通知单，是真正执行库存冲减的下游执行单据**——与PUM005采购入库单**共享同一张物理表**T_InvD_DocMst_PU/T_InvD_DocItem_PU，靠fTrType区分方向（RCT-PO/RCT-SUBP入库 vs ISS-PO/ISS-SUBP退货）；Post时同样调用GenerateAPBill生成红字暂估应付（fAPBillType="AP-RET"、fAPSrcType="30"）并自动审核；审核前置校验按记账日期汇总同一采购订单行的历史入库量与历史退货量，"入库量-退货量-本次退货量<0"则拦截；fReturnType字段中文注释写"1退货退款2退货补货"，但PUM008自动生成场景实际写入的值是3（不合格退货），注释与真实赋值不同步。
- **发票PUM020**：双路径fPISrcType（30订单/40暂估应付）；TransferPayAble双分支——费用类（物料fIsUpdAmt=1且fIsUpdQty=0）直生应付、存货类走结算；FIFO消耗式匹配（发票数量按fCDate排序逐行扣减fUnRevQty）；无匹配暂估拦截"当前入库单还未入库，该发票不可审核"；红蓝混选拦截。
- **结算PUM021**：**归属修正**——`PUM021_PurchaseSettledBusiness.cs`（713行）只是CRUD外壳+删除四重校验（凭证/应付单/回冲单级联/期间），**匹配规则11开关、红蓝回冲单生成、UpdateAPBill回写公式这些核心逻辑实际全在`PUM025_PUSettledQueryBusiness.cs`（3,783行，名字叫"查询"）**——`SettledInvoiceFromSameOrder`/`SettledInvoiceFromSameReceive`两个核心方法不挂任何Controller端点，只能靠`business.DoAction`进程内调用追到；匹配规则11开关（T_PUD_Rule_InvoiceStock：采购员/订单行/批次/项目/数量/不含税价/部门/含税价/公司/物料/供应商是否相同）**该配置表实际只读第一行**（`AutoSettledINVwithAPBill`方法`FirstAsync()`无WHERE条件），全公司全供应商共用同一条配置，不能按供应商/物料分别配置（界面名字"自动结算规则"容易误导为可分别配置）；结算类型三枚举；红蓝回冲单自动生成（参数ProvisionalProcurementEstimates，"当期完全结算不生成回冲单"需求33879，fFirstMstId防多票重复回冲20251103）；**fAPBillType确认有第三个枚举值"AP-REVERSAL"**（结算引擎回冲专用，与PUM006退货单用的"AP-RET"是两套不同场景）；UpdateAPBill回写公式（完全核销取整金额清累计误差/红字redOper翻转/三币分精度舍入），**PUM021与PUM025各有一份几乎重复的实现**；**两处FIFO匹配实现不同步**——`GetSettledEstDetailByOrder`有`qty<=0`短路判断，`GetSettledEstDetailByAPBill`同一判断被注释掉。
- **对账单PUM019_VenderBillCheck**：**不是一张会落库的单据，是纯只读对账查询工具**——`PUM019_VenderBalance.cs`（L11）`[SugarTable("", "ZURU_ERP")]`表名为空字符串，字段基本全IsIgnore；Add/Update/Delete/Audit等生命周期方法全部是未覆写的框架样板，直通`_businessBase`；真实功能只有`CommonQuery`驱动的两个聚合查询+一个转单动作`PoDetailToPoInVoiceAsync`。讲解时不要套用单据生命周期模板。
- **委外采购**：不是独立单据，是四张已有单据（委外工单PPM002、订单PUM004、入库PUM005、退货PUM006）上的业务分支，菜单上无独立"委外采购"节点；委外工单`PPM002_OutWorkOrderBusiness.Audit()`（L130起）**同步进程内直调**`_businessPuRequest.Add()`（L372）自动生成委外类型的PUM007采购申请单，业务类型取自`PurOrderType`表`fIsWw=true`那条记录（L470）；委外收货（PUM005，`fTrType=RCT-SUBP`）自动生成配套反冲单（`fTrType=ISS-SUB`，靠`fOthOrdID`配对）冲减我方发给供应商的物料库存，发料仓库主数据缺失会拦截"委外订单 %0 未获取到委外仓库…"（`CheckFlushVaild`，L2037-2054）；委外发料明细独立成表`T_PUD_OutsourcingOrder_Item`，应发/已领/倒冲/消耗/损耗五段数量分离记账；**PUM006确实存在委外退货分支**（`fTrType=ISS-SUBP`），`CheckOutSource`方法（L1030-1066）做"防串号"校验，退货类型必须与引用订单的真实`fIsWw`业务类型一致，否则拦截"采购订单{订单号}为委外采购订单，请检查！"；**新发现**：委外工单`PPM002_OutWorkOrder`与普通生产工单`PPM001`**共享同一张物理表**`T_PPD_Work_Order`，靠`fVdrID`是否有值区分——这是"同一张物理表按业务语义复用"范式在系统里的第三次出现（前两次：PUM005/PUM006共表用fTrType区分、SDM出库库存主键用计划模式区分），已足够构成一条正式的跨模块设计范式，见下方"通用机制"。

### 销售链（v4.0已闭环，六组十二册：报价核价/订单/预测冲销/发货出库/退货/发票收款核销）。销售↔采购互抛方向矛盾已核对清楚（见销售订单SDM004条目：双向都活，不是一活一停）。以下带日期标注的条目已按v4.0重新核实源码，其余条目沿用v3.0时代结论，尚未重新验证，引用时留意可能存在类似采购链那样的隐藏错误）

- **销售报价单SDM002/核价单SDM003（2026-09-02已核实）**：**与采购侧不对称**——销售取价链路是**活的**，`SDM004_SalesOrderBusiness.cs`（L560）调用`SetPriceByPriceLibrary`→`GetSalesPrice`（`SalesCommon.cs`L402-421，八要素匹配：公司/客户/产品/参考单位/币别/终端客户/日期区间/数量区间+`fEnable==true`），受订单类型`fIsPricing`开关控制，找不到匹配价格硬拦截保存；**SDM003不是刚性闸门**，更像可维护的价格主数据表——Audit/UnAudit/Post/UnPost/Close/UnClose全是未被改写的空壳方法，真正有逻辑的只有Add/Update（校验）和Enable/UnEnable（行级重叠检测`CheckForOverlaps`，在SDM003_SalesPriceBusiness.cs和SalesCommon.cs里各有一份几乎重复的实现）；SDM002的"禁止反审核"（L457-464）是**真正的后端硬拦截**（"已审核,不允许反审核,只能禁用!"）——同样的措辞，采购侧对应机制却是前端权限位，**方法论提醒："前端权限位vs后端硬拦截"这条范式不能预设哪一侧一定是哪种实现，必须逐个验证**；`TurnSoPrice`（报价转核价）复现PUM003"直接写死fStatusCode=20跳过Audit()"的同一套手法；转单生成的核价单编号用`"TSP"+Unix时间戳`，打破系统一贯的"模块代号+三位数字"编号规范；手工新增SDM003默认`fEnable=false`，`TurnSoPrice→SaveSalesPrice`转单生成的默认`fEnable=true`——同一张单据两个创建入口，默认可用状态不一样。
- **销售订单SDM004（2026-09-02订正）**：信用算法（fUseCredit+=fTotalFinalAmt折后总额、fRemainCredit-=、校验≥0；Add/Update占用、Delete释放，组件CustCreditCalculator）；审核四联动（冲销预测fIsWriteOff/服务单直生应收fShipType=2+CalcDueDate/抛转采购fSaTypCode="30"——**方向矛盾已核对清楚（2026-09-02）：不是"一活一停"，是双向都活**。旧结论"采购抛销售已停用"是错的（已在采购订单组纠正）；"销售抛采购是活跃侧"这半句是对的，但描述不完整——真相是`SDM004_SalesOrderBusiness.cs`（L1397-1456）和`PUM004_PurchaseOrderBusiness.cs`（L2183/L9008）里各自独立实现了一份方向相反的抛转方法，两份都叫`CreatePuOrderAsync`这个名字（**极易混淆**：SDM004里的`CreatePuOrderAsync`（L1471）名副其实创建采购订单；PUM004里的`CreatePuOrderAsync`（L9008）尽管名字一样，函数体里`var saleOrderDto = new SDM004_SalesOrderDTO()`、`mst.Adapt<SDM004_SalesOrder.SDM004_SalesOrder>()`，实际创建的是销售订单——**方法名是从对侧复制过来没改**，读代码时不能只看方法名）；两个方向都用`fTargetNo`/`fTranStatus`+来源类型判断（如`fPoSrcType=="30"`时禁止再次抛转）互相防重复抛转形成死循环，是一套刻意设计的双向公司间购销联动，不是谁停用谁的问题）；预测冲销均化规则（fIsSplit+fOrgSeqNo锚定原始行）；**反审核实为八重闸，不是七重**——此前记录漏了第八重`fSourceNo`外部单号校验（UnAudit，L2145-2148），完整八重：冲销预测/应收/抛转/出库/发货/工单/收款/外部单号；转出库五重校验（未审核/至少一行/未结案/未发货数/超库存）；**`TurnSoOut`不是"校验后转交人工新建"，是直接编排下游**——代码里直接调用SDM005的`DoAction("Picking",...)`和`Add(...)`生成出库单；客户料号自动沉淀AddNewProdCust；**公司间抛转订单在取价库价格基础上叠加利润加成**（`fNetPrice×(1+profitRate/100)`，加成比例取自`T_Sys_Transfer_Account`，此前未记录）；**`fPlanMode`（MTO/MTS/MTR/MTP）在订单保存时（`HandleCore`，L599-618）就已决定，不是出库时才决定**——是SDM004到SDM005的一条具体跨模块传递点；"直接写死状态跳过Audit()"这个手法（此前见PUM003/SDM002）**第三次出现**——`CreateForecast`（约L1920-1997）构造`T_SDD_Fcst_Clash_Master`时`fStatusCode`硬编码20、`fCommitCode`硬编码10，调用SDM009的`Add()`而非`Audit()`，随后手动补跑`LockInvAsync`+`CreateFcstClashRecords`重放Audit本该做的副作用；→发票过滤ABS适配红字；→收款过滤可收金额=含税-预付-已开票（赠品行排除）。（另：`Sales/SalesOrder/SDM004_SalesOrder.cs`与`PPM/WorkOrder/SDM004_SalesOrder.cs`两份同名实体都映射同一张物理表`T_SDD_Sales_Master`，后者是手工复制的只读镜像，供PPM生产模块查询销售订单字段而不必引用Sales项目，不是"哪份是错的"问题，是同步维护风险。）
- **预测配置SDM007/预测单SDM008/冲销单SDM009（2026-09-02已核实）**：**SDM007是纯配置表**（预测单类型），全部生命周期动作除Add/Update的英文名唯一性校验外均为空壳直通，不是业务单据；**SDM008的Add/UnAudit两个Actions文件是彻底的死代码**——全仓库grep确认没有任何`[CusAction(nameof(...))]`挂载它们，真实校验/赋值全部直接写在`SDM008_SalesForecastBusiness.cs`的`Add`/`UnAudit`方法体里（L49、L341-376），比"调用被注释"更彻底：连挂载特性本身都不存在；UnAudit为三重闸（已结案/已有冲销单/已有生产计划）；均化（`SFSplit`自定义DoAction）算法：按均化周期（1/7/30天）用`daySplitCount=数量/总天数`逐周期`floor(daySplitCount×周期天数)`切分成多条子行，最后一条用总量减已分配量收尾，原行与新行以`fOrgSeqNo`锚定，均化后原行禁止修改；**`LockInvAsync`/`UnLockInvAsync`命名与实际效果相反**（`SalesForecast.cs`L196-305）——`LockInvAsync`实际是**增加**`fUnLockInvQty`（释放锁库额度），`UnLockInvAsync`才是**减少**（收回释放、恢复锁定），命名和效果反着来，讲解/二开时极易踩坑；冲销匹配算法为"未来优先"贪心分配：`fNeedStartDate≥订单日期`的预测行先消耗，同优先级按日期从早到晚，逐行取min(订单剩余量,预测行可冲销余量)；SDM009真正挂载的`CheckAddAop.cs`与`UpdateAop.cs`存在几乎逐行重复的校验代码；`T_SDD_Fcst_Item.CheckCanOperate()`（L209-229）是本组唯一用private-setter+专用方法强制业务不变量的正面设计案例；`Business/SDM/SDM009_SalesFcstClash/SDM009_SalesFcstClash.Model/test.cs`确认为空占位类，纯遗留代码。
- **发货单SDM010/出库单SDM005（2026-09-02已核实）**：分单四键GroupBy（`fBukrs`公司+`fCustID`客户+`fTermsCode`收款方式+`fCurrCode`币别）；可发货公式fQty-fSendQty-fSendRetQty+fReplenishmentQty（做单退货口径，源码注释保留修订记录）；反审核唯一闸"有出库单记录"；**"发货单转采购验收单（CreatePuArriveOrder）已停用"确认为真**——连调用判断的分支体都被注释（`SDM010`相关代码L212-368），比"调用被注释"更彻底；**"Post六步"实为12个可独立失败的子阶段**：①存在性/过账状态校验②期间校验③仓库校验④计划模式路由计算库存主键⑤12字段库存校验（不是"十维"，`SDM005_SalesOutBusiness.cs`L709-722，`fIsLocation`/`fInvType`是否该算独立维度存疑）⑥序列号三校验⑦`_businessBase.Post`落库⑧更新`fTrQtq/fTrScrQtq`并调`UpdateStock`生成库存事务⑨回写订单`fOutQty`⑩`LockInvAsync`释放锁库（命名与效果反转，同上一组SDM008结论）⑪自动生成并自动审核暂估应收ARM008（`fARBillType`按`fTrType`分AR/AR-RET，编号"SOT"+时间戳，与SDM003"TSP"+时间戳打破编号规范是同一手法）⑫若关联订单`fTargetNo`有值则联动生成对方公司采购入库单（`Actions/TransferAop.cs`的`CreatePurReceiveAsync`，此前未记录的完整实现）；**"Picking"这个DoAction是库存拣货分配引擎**——按主表`fPickingRules`（FIFO/LIFO/NOSUG）从可用库存挑货，返回预填好仓库/批次/序列号/预计出库数的出库明细行草稿，不落库，只是给Add阶段用的建议数据，不是"直接生成出库单"；**未审核删除物理连交易历史**（全链唯一物理删除）。
- **销售退货SDM006（2026-09-02已核实）**：**无质量判定环节**——全仓库grep确认没有任何QC/质检字段或方法介入，客户退货是仓库收货即登记，不像采购侧有IQC/OQC把关；**单张单据一步完成，没有"通知+执行"分离**（不像采购侧PUM014+PUM006拆两张），全生命周期Add→Audit→Post都在SDM006一张单据内；**`fARSrcType`的"待定"注释（L695）是真实死分支**——三元表达式因查询已强制`fTrType=="RCT-SO"`（L485），"ISS-SO"分支永远不会命中，`fARSrcType`实际恒为"30"；**信用额度释放时机与SDM004不对称**——退货单在**Add阶段就立即释放**信用额度（`SetCustCredit`），不等审核，Delete时用`ReturnCredit`收回，对照SDM004是审核才占用额度；**两套"退货数量"字段口径不同**：`fSendRetQty`（做单口径，Add时更新，供SDM010可发货公式用）vs `fRetQty`（过账口径，Post时`CalcRetQty`计算，回写策略是"历史全量重算覆盖"而非增量累加，与采购侧`fAccum`累计字段的增量策略不同，二开时不能想当然套用累计字段的加减逻辑）；双重防超发校验（Add阶段三条即时数量校验`SD_SalesOutValidRetQty1/2/3`+Audit阶段按记账日期重新汇总的时间维度校验`CheckOthOrdPostingDate`，两者维度不同不是重复代码）；**确认与SDM005共享同一张物理表**`T_InvD_DocMst_SD`/`T_InvD_DocItem_SD`（`fTrType`区分`ISS-SO`出库/`RCT-SO`退货），是"物理表按业务语义复用"范式第四次出现。
- **销售发票SDM024（2026-09-02已核实）**：选单默认量=fQty-fAccumInvoiceNum；混开拦截实为**四条独立校验**（公司/客户/币别/蓝红，不是此前记录的"三拦截"，漏了币别一条）；UpdateSOOrder双向回写（oper=±1，应收行FIFO消耗，三币按各自精度舍入）；已生成应收禁反审核（`UnAudit`L163-176只检查`ARM002_ARAbleItem`是否存在行，这条红线是否真正生效取决于下面的`AccountsRecAble`配置开关）；**暂估应收冲回与采购侧暂估应付冲回不对称**——采购侧有明确的红蓝回冲分录（PUM021/PUM025），销售侧没有：SDM005出库Post生成的暂估应收是`ARM008_ARBill`（表`T_ARD_ARBill_Master/_Item`），SDM024发票Add()（`UpdateSOOrder`/`UpdateARBill`，L968-1102）只是把这张暂估应收单的`fChkQty`/`fChkAmt`按FIFO或直接ID匹配标记"已消耗"，**不生成红冲记录**；真正拿去收款核销的正式应收是**另一个实体**`ARM002_ARAble`（表`T_ARD_ARAble`），在发票Audit时由`GenerateArable`（L636-741）另起一条生成，**且只在系统参数`AccountsRecAble=="1"`时才生成，否则什么都不生成**；`ARBill`（暂估应收）与`ARAble`（正式应收）表名前缀几乎一样，容易混淆，注意区分。
- **收款单ARM004**：明细核销字段组fRevQty/fRevAmt三币；已核销禁反审核（先撤核销）；**红冲只冲未核销余额**（fQty=(fQty-fRevQty)×-1，未税反算fNetAmt=fAmt/(1+税率)按精度AwayFromZero）；红冲后自动核销（失败不阻断）；资产租金回写（fDealingsSrcType=12）；三种可核销目标（正式应收ARAble/发票/订单预收`fPrePay==2`）与红冲公式经2026-09-02核实与源码一致，无需修正。
- **核销OffsetCommon（2026-09-02从应收侧独立核实，结论一致）**：应收应付同引擎（**物理上放在`ZURU_ERP.Base.BusinessCommon\APM\`命名空间下**，不是中立的Common位置，是个容易被忽略的归属细节）；`ProcessReceiveBillOffsetAsync`/`ProcessARAbleOffsetAsync`（应收侧）与`ProcessPayBillOffsetAsync`/`ProcessPayAbleOffsetAsync`（应付侧）方法真实成对镜像，靠`FinTypeCode="AR"/"AP"`区分（`ARM006_OffSetBusiness.Post`硬编码`FinTypeCode="AR"`）；行对行取最小值匹配（min|应收未核销|,|付款未核销|，符号随应收侧），剩余给人工；ShouldSkipVerifyScheme跳过场景；ApplyOffsetResult保留201警告态。

### 库存链（v4.0已闭环，四组八册：其他收发与报废/调拨/盘点与盈亏/领料退料申请）

- **其他入库INV001/其他出库INV002/报废出库INV019（2026-09-02已核实）**：三方**共享同一张物理表`T_InvD_DocMst_Inv`**（靠`fTrType`=`RCT-OTH`其他入库/`ISS-OTH`其他出库/`ISS-SCR`报废出库区分），是"物理表按业务语义复用"范式**第五次出现，且是首次三方共表**（此前四次都是两方）；INV001↔INV025非生产退料申请单、INV002↔INV022非生产领料申请单存在耦合——`fCntSourceType=="REQ"`+DoAction`"Mst||GetREQOrdItem"`选单（不落库）+Add/Update/Delete/Post/UnPost五个动作双向回写申请单选单数/过账数/结案状态，申请单自身完整规则留给库存链第四组"领料退料申请"展开；`INV001_OtherReceiptBusiness_old.cs`/`INV002_OtherIssueBusiness_old.cs`确认为完全死代码（无任何外部引用），与`PUM004_PurchaseOrderBusiness_Old.cs`同类；**"AOP特性主动注释掉+逻辑内联复制"新变体**——INV001的Post/UnPost、INV002的Add/Post/UnPost，`[CusAction]`特性被注释导致切面不再挂载，但对应Actions切面类文件仍留在代码库、内容与主流程手写逻辑几乎逐行重复，形成"孤儿代码"（比范式4已记录的"整段注释死代码"更隐蔽：这次是特性声明被注释、类文件本身完好，容易被误认为仍在生效）；`T_InvD_DocItem_Inv`明细表被至少8个不同项目独立声明C#类副本，是与`SDM004_SalesOrder`/`PurchaseRet.cs`同类的"表结构跨项目重复声明"架构惯例；INV019报废单联动校验销售订单`fPlanMode`必须是MTO/MTR，复用了销售链已验证的计划模式路由机制；**已知缺口**：本组未找到类似PUM/SDM链那样明确的应付/应收凭证生成代码（只看到`fPostingID`+`CheckVoucher`存在但未追出具体凭证生成逻辑），财务知识模块暂缺完整借贷分录表，留待后续核实，不编造。
- **调拨INV003（2026-09-02已核实）**：主Business文件（`INV003_TransferBusiness.cs`，4324行）负责三分支路由（WINP工厂内/FPTP工厂间/FMTM物料转物料）和校验编排，真正的计价/汇率/库存成本处理在独立的`INV003TransferProcessor.cs`（719行，主文件三处显式调用L251/L455/L547）——这次调用关系清晰可见，不是"PUM021/PUM025"式的隐藏归属，但仍提醒算钱逻辑要去Processor类找；**INV003自己的业务主表是独立的`T_InvD_InvTrMst`，不与INV001/002/019共表**，但审核后生成的执行文档复用`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`，新增4个`fTrType`（`ISS-TR`/`RCT-TR`一步式、`ISS-TRIN`/`RCT-TRIN`分步式在途），该表现已确认承载至少7种`fTrType`、覆盖4类单据；**确认支持跨公司调拨**（`fISBukrs`≠`fRCBukrs`触发双公司会计期间校验），`INV003TransferProcessor`有完整跨公司本币/第二本币/汇率处理逻辑，成本确实受影响，不是纯位置移动；**死代码第三种形态**：`CheckWarehouse.Valid_new`写好但从未被调用，只有`Valid`在生效，是"同一个类内部一活一死的方法对"（前两种形态：完整独立的`_old.cs`类、AOP特性被注释但类文件完好）；`OneStepTransfer`（L160）是从未被调用的空方法（只返回success），与真正干活的`HandleOneStep`（L1963）名字相似但完全是两个东西；技术风险：多处`AuditBefore`/`UnAuditBefore`/`PostBefore`用`.GetAwaiter().GetResult()`同步阻塞调用异步的`CheckPeriod.CheckPeriodStatus`，是潜在线程池饥饿/死锁风险点；`HandleOneStep`插入ISS/RCT执行单之间未见显式事务包裹，原子性依赖外层调用栈。
- **盘点计划INV006/盘盈INV004/盘亏INV005（2026-09-02已核实）**：**实体类命名混乱已理清**——`ZURU_ERP.Base.BusinessModel.Stock.InvPlan`下的`Com_*`系列是独立声明的第二套类，只作共享方法`AutoPost`的参数类型用，映射的是**同一张**物理表，不是另一张表；真正落库实体是`InvSurplusMst`/`InvSurplusItem`（INV004）与`INV005_InvDeficit`/`T_InvD_DocItem_Inv`（INV005），两者都落在INV001/002/003/019已在用的共享表`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`上（第六次"物理表按业务语义复用"，具体新增fTrType取值待补）；INV006自己另外还留了第三套本地重复类`InvSurMst`/`InvSurItem`，只在`UnAudit`里用；**盘点计划审核后自动联动生成盘盈/盘亏单，不是人工另开**——`INV006_InvPlanBusiness.Audit`（L240-400）调用`GenInvSurplusOrDeficit`直接构造并落库"已审核"状态的盈亏单（`fStatusCode=20`/`fCommitCode=0`硬编码，注释标注"2025.01.10与Frank.Yang沟通"）——"直接写死状态跳过Audit()"手法**第四次出现**（此前三次：PUM003 AddPrice、SDM002 TurnSoPrice、SDM004 CreateForecast）；盈亏计价用`StockCommon.CalcAmt`（加权平均成本），不是人工定价；INV006没有PostAop，过账动作实际发生在INV004/INV005。**新发现**：`UnAudit`（L719-762）物理删除盈亏单，但配套删除`T_InvD_TrHistMst/Item`（库存交易历史）的代码2025-11-25被注释——已过账计划反审核后存在"交易历史孤儿数据"风险；`INV004_InvSurplusBusiness.AutoPost`与`INV006_InvPlanBusiness.Audit`各自独立重复实现了一份"全部过账→结案计划→解冻仓库"逻辑（重复代码，非共享）。
- **非生产领料申请INV022/非生产退料申请INV025（2026-09-02已核实）**：**"责任链模式"这条预设假设被推翻**——INV025的`Handle\`目录下`CheckDateHandler`/`CheckKeyOnlyOneHandle`/`GenerateOtherInboundInvHandler`/`GenerateOtherOutboundInvHandler`/`GetDBEntityHandler`/`NotActionHandle`/`SetDefaultValueHandle`/`SplitAddHandle`并没有共同接口/基类，不是责任链模式，是各自独立命名的单一职能辅助类，从`AddAop.cs`/`UpdateAop.cs`/`CloseAop.cs`/`UnAuditAop.cs`/`UnCloseAop.cs`及主`Audit()`/`TransferOrder()`方法里按需分别调用（**方法论提醒：即使类名看起来像某种设计模式，也要先确认有没有共同接口/基类再下结论，不能只看命名风格**）；INV022的真实落库实体是`InvIssReqMst`/`InvIssReqItem`（模块本地Model文件夹本身就是实体，不是DTO，落库表`T_InvD_IssueReq_Master`，BusinessModel下没有专属声明）；**INV022不是纯"非生产"**——携带`fWOrderID`/`fWOrderSeqNo`，配置`IsAutoGenPPReqInInvReq`打开时会在Add/Update阶段自动把匹配行拆分成真正的生产消耗申请（`PPM049_WOCnsmpReq`，L54-86/L220-318）；INV022的`AuditAop.cs`的`[CusAction]`被注释（主文件L449），其`Before`/`Before_WaitToEnable`/`After`不再触发——"AOP特性被注释但类文件完好"死代码**第四次出现**，且其私有方法`CheckAndOperateWOCnsmpReq`与生效方法几乎逐行重复；`GenerateOtherOutboundInvHandler`（INV025）是真正未被调用的对称占位方法（为了和`GenerateOtherInboundInvHandler`对称而写，从未被使用）；**"申请→执行"这套表面统一的模式，两侧实现策略完全不同**——INV022→INV002走`Picking`这个DoAction（FIFO库存分配），INV025→INV001是手工逐字段重建整份明细，不是共享代码；共享配置键`IsReqAutoGenInvDoc`两模块检查方式不同——INV022检查字符串值、未设置时返回失败但事务已提交，INV025检查`T_Sys_Config`是否存在该行、行不存在时静默跳过；INV025的`Post`/`UnPost`注释里还留着`[CusAction(nameof(CloseAop))]`/`[CusAction(nameof(UnPostAop))]`这类复制粘贴痕迹，该模块实际连`UnPostAop.cs`文件都不存在。

### 生产链（v4.0已闭环，六组十二册：生产工单/委外工单生产侧/工单领料与消耗/领料退回/完工入库与报废/模具工单与产品替代。不含MPS/MRP前缀的计划类模块，留给未来的计划模块专册）

- **生产工单PPM001/PPM001Multi/工单变更PPM050（2026-09-02已核实）**：**工单真实生命周期与采购/销售单据不对称**——Add/Update/Delete/Audit/UnAudit/Close有真实逻辑，但Post/UnPost/Enable/UnEnable/Submit/UnSubmit在三个Business类里全是未实现空壳；**真正的状态机不在Audit/Post，在自定义`DoAction("DoOperation")`**，靠`fIsPlanConfirmed`（计划确认）/`fIsConfirm`（下达）/`fIsSuspend`（挂起）三个独立布尔字段驱动，不是标准的fStatusCode单字段状态机；**需求穿透字段纠错**——真实字段是`fSalesOrderNo`/`fSalesSeqNo`/`fSalesOrderID`（订单来源）或`fSFOrderID`/`fSFOrderNo`/`fSFSeqNo`（预测来源），**不是旧09文档说的`fOrgSalesOrderNo`**——`PPM001_WorkOrder.cs`实体里根本没有这个字段；**重大发现：`PPM001_WorkOrderMulti`不是批量包装，是完全独立的第二套物理表**——`PPM001_WorkOrder`落`T_PPD_Work_Order`，`PPM001_WorkOrderMulti`落`T_PPD_Work_Order_Master`/`_Item`/`_Status`，两套模型的Business类/实体/生命周期各自独立实现，支持多工序状态链式排产、图纸收集、换车间重排，其"变更工艺"/"生产退工艺"DoAction会直接生成PPM050变更单（`WorkOrderChangeCommon.GenerateWochangeAsync`）——这是与范式6（一张表多种含义）方向相反的新模式（"同一业务概念两套完全独立物理表并行"），**2026-09-02补充精确化**：这套`T_PPD_Work_Order_Master`/`_Item`表不是PPM001专属，是**普通工单Multi与委外工单Multi（PPM002_OutWorkOrderMulti）共用的同一张Multi表**（`[SugarTable]`标注确认一致），不靠额外判定字段区分，靠记录本身携带的完整信息区分——即"两套物理表并行"准确说是"主表T_PPD_Work_Order按fVdrID区分普通/委外（范式6同类），Multi表T_PPD_Work_Order_Master则是主表之外的第二套体系，且这第二套体系本身也被普通/委外两侧共用"，待纳入册C正式范式目录；`ZURU_ERP.Base.BusinessModel/PPM/WorkOrderMulti/`目录下`PPM001_WorkOrderMulti*.cs`与`PPM_WorkOrderMulti*.cs`两套类映射同一张表，又是一例"同表多份声明"；**PPM050变更单"下发"不是版本快照，是直接覆盖写回**——`WoChangeHandle`用`Updateable().UpdateColumns()`覆盖工单主表/明细/工序状态，历史变更只能靠变更单自己的前后值字段追溯；`UnAudit`是无条件永久硬拦截（方法体第一行直接返回失败，基类调用被注释）——范式5"后端硬拦截"目前最干净的正例；PPM050审核成功会生成/停用成本模块`T_Co_FP_WOrder_Dimensions`/`T_Co_FP_ProdOrder_Type`维度记录，是工单变更影响成本核算的具体落地点。
- **委外工单生产侧PPM002/PPM002Multi（2026-09-02已核实）**：加工费字段`fProcessFee`/`fProcessPrice`确实落在工单主表`T_PPD_Work_Order`上，但MRP投放生成工单时初始化为0（`PPM023_MpsMrpMakePlanBusiness.cs`L1421/L1545-1546），委外工单自身的Add/Audit全文grep确认**不读不写**这两个字段，只能人工填写或通过PPM050变更单复制/调整，**不会从采购订单自动回填**（与采购侧"委外采购"册讲的委外物料暂估是两条独立的价值记录，不要以为加工费会自动对齐采购价）；委外工单Audit（L130-1499）生成PUM007采购申请的对象核实为**BOM里`fPurTypeCode=="30"`的外购子物料**（`createOutWorkOrder=="0"`时，L354-378），业务类型统一打`PurOrderType.fIsWw==true`（L468-472）——申请对象是BOM子物料，不是委外加工费本身；PPM002_OutWorkOrderMulti的DoAction只有DoOperation/CommonUpdate/CalPlanDate/GetWipFishQty/GetMouldAssignItems五种，**没有**类似PPM001_WorkOrderMulti"变更工艺"那样主动生成PPM050的动作，只在Update/Delete时做只读保护性拦截（查已有变更单防止误删）；委外工单Audit方法体内（L157-164）确认BOM为模具类型（`fBomType==6`）时直接拦截审核，与普通工单共用同一条校验。
- **工单领料与消耗PPM003/PPM013/PPM049（2026-09-02已核实）**：**PPM003确实使用真实的策略模式+责任链**（`ValidationStrategyFactory`按`fCntSourceType`分派四种策略，`ValidationHandler`抽象类构成真正的Chain of Responsibility，`SetNext`/`HandleAsync`齐全）——与库存链INV025"责任链假设被推翻"正好相反，这次是真的，**方法论提醒：既不能预设某段代码一定是/一定不是某种设计模式，都要看有没有共同接口/基类和真实的链式调用**；**PPM013不是被动展示层，是有完整生命周期（Add/Update/Audit/UnAudit/Submit/Post/Close）的独立单据**，工单审核时按BOM展开生成，是"计划领料量"的计划单据，PPM003据此校验并回写"已领数量"（PPM003才是执行层）；**CheckAop.cs与NewCheckAop.cs两代验证机制全部是孤儿**——`[CusAction(nameof(NewCheckAop))]`本身被注释，两个文件都没有挂载点，真正生效的是Application层责任链；PPM049→PPM003**有两条路径**：系统参数`IsReqAutoGenInvDoc`（与INV022/INV025共用同一个配置键，第三次出现）打开时审核即自动生成消耗记录，关闭时才是手工选单；**技术风险**：PPM003的`AuditAop.cs`与`PostAop.cs`里会计期间校验（`PeriodCommon.PPMPeriodDateCheck`）**均被注释**，当前系统对已关闭会计期间的领料记账没有任何拦截；**"已领数量"存在三个不同字段、不同路径写入且未见交叉校验**——`fQty`（WO来源，Add时内存更新）、`fSelTransLateQty`（REQ来源校验用）、`fIssReqQty`（REQ来源，Post时原生SQL回写），二开/对账时要弄清楚查的是哪一个口径；倒冲（`fIsBackFlush`）在本组三张单据里恒为false，真正触发点在完工入库PPM011；**PPM013精确定位补充**：挂在Multi工单体系（`T_PPD_Work_Order_Master`）下，不是PPM001主表体系（`WorkIssueDecorator.cs`L49-51、`AuditAop.cs`L32-34多处联表证实）。
- **领料退回PPM005/PPM052（2026-09-02已核实，与上一组PPM003/PPM013/PPM049的镜像对称性核查）**：**会计期间校验不对称**——PPM003的Audit/Post期间校验被注释，**PPM005的Audit/UnAudit/Post/UnPost四处期间校验全部真实生效**，同模块镜像单据的期间管控待遇不同，二开/审计时不能假设两边一致；**CheckAop孤儿代码第二例**——PPM005的`CheckAop.cs`（899行完整校验/定价/仓位逻辑）挂载特性`[CusAction(nameof(CheckAop))]`在`Add()`里被注释，与PPM003的CheckAop/NewCheckAop属于**同一次"旧AOP单体校验→新Strategy+责任链"架构迁移**留下的孤儿，证明这是系统性迁移模式，不是孤例；**物理表确认共享**：PPM005主表`T_InvD_DocMst_PP`与PPM003共表，是"物理表按业务语义复用"范式的又一实例；PPM052/PPM049则**各自独立建表**（`T_PPD_IssueRetReq_Master` vs `T_PPD_IssueReq_Master`），不共表——同一对"申请层"镜像单据反而不共表，与"执行层"镜像单据共表形成对比；共享配置键`IsReqAutoGenInvDoc`**第四次出现**（PPM052.Audit L412），PPM052→PPM005走`ModuleLoader.LoadBusinessModule`+`GenerateVoucher`，与PPM049→PPM003机制一致；**新发现**：`VaildReturnQtyAsync`记账日期防超发校验未覆盖SUBWO/SUBPO两种委外来源，是潜在校验缺口（`PPM005Common.cs`L255-331）。
- **完工入库PPM011/工单报废PPM006（2026-09-02已核实）**：**倒冲机制真正落地**——应倒冲数量=min(完工比例分摊量,领料单剩余未领量)，取自PPM013领料单**工单创建时锁定的`fMustQty`**，不是当前最新BOM，延续第一组"生产工单"讲的BOM版本锁定设计（`PPM011_WOGoodsReceiptBusiness.cs`L1478-1493）；**完工计价纠正旧09文档**——单价来自`GetSVProdPrice`（当前库存成本价，`CheckAop.cs`L170），不是"料工费实时汇总"，真正的完工成本在月末FCM核算才产生；**CheckAop第三次出现，这次是真实生效**（挂载特性未被注释）——与PPM003/PPM005两次孤儿判定相反，**再次印证方法论：不能因为前两次是孤儿就预设第三次也是，每次都要单独核实挂载特性**；**PPM006工单报废与库存链INV019其他报废出库单完全无关**——不共享物理表、不产生库存事务，Post/UnPost是从未实现的空壳，只改领料单明细的统计字段`fScrapQty`/`fWipQty`——**死代码第四种形态：从未实现的空白样板方法**（区别于①整段被注释②独立`_old.cs`类③特性注释但类文件完好——这种是方法体本身就是空的，从一开始就没写过逻辑，不是"曾经活过又被注释"）；完工入库Delete级联清理（倒冲主表+明细+交易历史三处）完整，是"回写必须可逆"的正面案例，与INV006盘点计划反审核留下交易历史孤儿数据的问题形成对比。
- **模具工单PPM033/模具工单批量PPM034/工单产品替代PPM012（2026-09-02已核实）**：**`fBomType==6`模具类型BOM与PPM033模具投产单是两套不同机制**——`fBomType==6`是PPM001/PPM002自己审核时检查的条件（工单仍落共享表`T_PPD_Work_Order`），与PPM033无关；但PPM033主表`T_PPD_Mould_Order_Master`审核动作会通过`fMOrderID`外键批量确认/审核其下挂的一批Multi工单行（`T_PPD_Work_Order_Master`）和领料单（`PPM033_MouldOrderBusiness.cs`L89-302）——**审核一张模具投产单实际是批量启动一批关联工单，不是简单改自己的状态**，其错误消息资源键直接复用领料/工单模块文案，是代码搬运痕迹；**PPM034确认是纯批量工具，无独立业务实体**——标准CRUD全是`_businessBase`直通空壳，AOP特性注释从未启用，真实逻辑在三个自定义方法，其中`MouldWorkOrderProduction`**直接构造插入`T_PPD_Work_Issue_Master`，绕过PPM013/PPM003的Business层校验**，是一个跨模块校验盲区（技术风险）；**PPM012确认是"物料替代"不是"成品替代"**（表`T_PPD_Prod_Replace_Master`，需求穿透字段`fSalesOrderNo`/`fSFOrderNo`/`fPlanMode`与工单口径一致）——PPM012自身从不主动应用替代逻辑，是**计划层预案**，真正消费方是PPM001审核/生成工单时按`fUpperOrderID`+`fStatusCode==20`+`fCloseCode==0`被动查询匹配（`PPM001_WorkOrderBusiness.cs`L512-513）。

### 质量链（v4.0已闭环，两组四册：检验方案与检验项目/生产检验单与设备验收）

- **检验方案QMM020/检验项目QMM030（2026-09-03已核实）**：QMM030（检验项目）是"怎么测"的可复用模板，本身无合格标准字段；QMM020（检验方案）方案头+明细两层，明细行引用QMM030项目时**复制code/name快照，非实时联表**，只有方案明细行才有上下限/目标值/公差——判定标准被刻意下沉到方案层，与"测什么"解耦；抽样标准`fSampStdID`是外键指向另一张未在本组代码范围内的主数据表，未强行展开、未编造国标抽样逻辑；死代码：QMM030的`AddAop`挂载被注释、QMM020的Add/Update从未挂载过任何Aop特性。
- **生产检验单QMM010/设备验收QMM040（2026-09-06已核实，修正第一组"两条线不相交"的结论）**：**"检验方案不服务于IQC/生产检验"只在自动生成时刻成立，人工触发时刻不成立**——QMM010/QMM040均自动生成时不引用QMM020，但都有一个真实可调用的`DoAction("GetQualityScheme")`端点（QMM010L629-716/QMM040L369-453），检验员打开单据后可按`fQcCode`匹配指定方案或回退取全局默认方案（`fIsDefault==true`），批量复制`QMM020_QualitySchemeItems`到检验单明细——是"人工触发式引用"，不是"完全不相交"；**GenAssetCardReq双路径**：`EARQcMst.fEARSourceType`区分——`"1"`采购验收来源，审核后按配置`AutoAACARD=="2"`自动或手动调存储过程`AAM_AssetCard_Add`**新建**资产卡片；`"2"`在建项目来源（`BDM042_ProjectBaseBusiness.CreateEARQc`L510-611显式生成），审核后按`fRefCode`找已存在的卡片`Updateable`**覆盖更新**原值（取`V_AAM_AccessEquip`视图汇总），不新建；**QMM010判定结果反馈上游**：`fSourceType=="WORC"`（完工）通过`ModuleLoader.LoadBusinessModule`回写完工入库单PPM011；`=="POAO"`（采购）原生SQL回写到货单PUM008的`fIsQcApproved/fEligQty/fNoteligQty`并**倒扣**采购订单`fAccumArrvNum`；**知识边界如实标注**：PUM008生成QMM010时传参`AddOrderProdQc(qcRequests,false,1)`，PPM011传参用默认值0，这个参数在存储过程`Qmm_Pub_AddProdQc`（纯SQL，C#不可见）内部如何路由到QMM010还是QMM040，未越权猜测，留白；**范式5反例**：`fEARSourceType=="2"`反审核后端**完全没有校验**（纯前端权限位），`=="1"`分支却是真实硬拦截（"已生成资产卡片,不可反审核!"）——同一张单据的两个来源分支，一个是权限位一个是硬拦截，不能按"这张单据是权限位/硬拦截"一概而论，要按分支单独核实。
- **安全风险升级为系统性架构惯例，非QMM030孤例**：QMM010/QMM040的Delete/Audit/UnAudit普遍用字符串插值拼SQL（QMM010约L118/122/178/180，QMM040约L467/469等）——**这是质量模块（可能更大范围）反复出现的SQL拼接惯例，不是QMM030一次性的疏忽**，建议作为一类问题整体排查修复，不要只补QMM030那一处。

### 计划链（v4.0已闭环，三组六册：计划期间与计划项目/MRP运算引擎/MRP工作台与投放。不含齐套检查PPM044等查询类子模块）

- **计划期间PPM014/计划项目PPM015（2026-09-06已核实）**：PPM014是纯配置表——"计划展望期"，MRP运算的时间轴切分规则（几段时区×每段几天，合计≤730天）；**PPM015不是"项目管理"（推翻望文生义猜测）**，是"MRP计划方案"——运算的完整参数配置文件，约40个开关（需求来源/净需求公式因子/合并规则/投放规则/仓库范围），主表几乎全字段`IsIgnore=true`，真实存储是EAV式明细表`T_PPM_Plan_Project_Item`（Key-Value）；`FormulaInput`/`FormulaOutput`**不是通用公式引擎，是"公式文字预览"功能**（`GetFormula`，把开关状态拼成人话公式字符串给用户看，不做真实计算）；`Eng_PlanProject_Item`（`ENG_T_PPM_Plan_Project_Item`表，主键多一个`fMRPVerNo`版本号）**不是同表多份声明的历史遗留错误，是刻意设计的MRP运算快照表**，运算发生时留存"当时用的是什么参数"的审计痕迹——**方法论补充：表结构相似不代表一定是重复声明的bug，也可能是刻意的快照/审计设计，两种情况都要考虑，不能只往"bug"这一个方向想**；`t_MRPM_JobRunMoniter`表首次出现，是MRP运算与方案配置之间的耦合线（删除保护用它判断方案是否已被运算引用），留给下一组"MRP运算引擎"核实写入逻辑。
- **安全风险范围扩大**：`PPM015_PlanProjectBusiness.CommonQuery`对`fPlanPrjID`和`fBukrs`做字符串插值拼SQL——**SQL拼接问题已确认跨质量模块（QMM010/030/040）、计划模块（PPM015）两个模块，是系统级架构惯例，不是单一模块的问题**，建议全仓库排查同类写法（`DeleteAop`是干净的参数化查询，可作为整改的正面参照写法）。
- **MRP运算引擎ZURU_MRP（2026-09-06已核实）**：**MRP_Core与MRP_DocAllot两套同名Calculator类都是活的，不是重复声明/死代码**——有确凿调用点证据：`MRP_Core.Calculator`由`PPM020_MpsMrpWorkbench`的`MRP_CalculateDataAop.cs`（L42/L106）实例化，是真正的净需求运算主引擎；`MRP_DocAllot.Calculator`由`PPM044_DemandKittingAllChkQuery`的`MRP_DocAllotAop.cs`实例化，是独立存在的"齐套检查"子引擎，两者服务不同业务目的；**引擎本身零直接数据库访问**——`ZURU_MRP\`目录下没有`SqlSugarClient`调用或`[SugarTable]`实体，是纯内存计算器（`Calculator`类），靠`MRPArgs`喂入`DataTable`、`DbObjConvert`转换，真实的数据库读写发生在`MRPCommon.cs`调用的存储过程里（`SP_MRPD_GetMRPData`、`SP_MRPD_SaveMRPResult`等），**这部分SQL在C#代码里不可见，是明确的知识边界，未越权猜测**；**旧09文档字段名与代码不符**——`fRequireQty`/`fHaveOrderQty`/`fNeedQty`在`MRP_Entity`/`MRP_Model`任何类里都找不到，运算内存里真实字段名是`fDemandQty`/`fGrossRqQty`/`fPlanQty_Demand`/`fPlanQty_Stk`（旧文档字段可能属于存储过程内部写入的持久化结果表，本次未能从这部分代码区域验证，如实标注为未验证而非编造映射）；**"五大数据源"框架被精确化，不止五种**——`DemandItem.fSrcType`真实编码值至少9种（1=销售订单/2=预测/3=MPS/40/41/42=上一轮MRP或工单或申请单残留的未清需求/80/89/90=供给侧或安全库存边缘场景）；`PORC`（`Calculator.PORC.cs`）= Planned Order Receipt（计划订单接收，POQ周期法vs再订货点法的批量规则）；`RMat`（`Calculator.RMat.cs`）= 原材料/BOM展开，含替代料整批替代/混用替代与回滚处理；`t_MRPM_JobRunMoniter`确认由PPM020写入（`fEng_Status`/`fEng_StTime`等字段），印证上一组"运算与方案配置耦合线"的猜测；**留待下一组核实**：`ReplaceMst`/`ReplaceItem`（MRP运算里的替代料）是否读的是与生产链PPM012同一张源表`T_PPD_Prod_Replace_Master`，本组未能从存储过程外部验证，明确留白。
- **MRP工作台与投放PPM020/022/023/024（2026-09-06已核实，回补上一组留白）**：**投放机制确认走正式Business层Add()，不是绕过校验**——PPM023投放生产计划调用`provider.GetBusiness<PPM001_WorkOrderMultiDTO/PPM002_OutWorkOrderMultiDTO>().Add(...)`（`PPM023_MpsMrpMakePlanBusiness.cs`L1634-1645）；PPM024投放采购计划调用`PUM007_PurRequestDTO.Add(...)`（`PPM024_MpsMrpPurPlanBusiness.cs`L1668），委外分支按`fPurTypeCode=="30"`路由；**重大发现："自动投放"完整实现但调用点被整段注释**——`MRP_CalculateDataAop.AutoTransOrder`（约L170-216）完整实现了读取PPM015方案`CreateObjectBill`开关后自动批量投放的逻辑，唯一调用点在`MrpCalculate`方法内（约L126-144）被注释"暂时不启用"；**重大发现：存在与人工投放路径完全并行的独立全自动流水线`ADM025_OneKeyAutoCreate`**——通过存储过程`SP_MRPD_AddWorkOrder`/`AddPurchaseApp`/`PRPushToPO`/`POSynToSO`实现数据预检→计算→自动新增工单→自动新增采购申请→下推采购订单→同步销售订单的全链路，**与人工投放路径（PPM020/023/024）互不知晓，两条路径都能把同一份MRP运算结果转成工单/采购申请，存在重复投放风险**，需要业务侧确认实际生产环境用的是哪一条路径、另一条是否该下线；替代料源表留白已回补——`ADM025_OneKeyAutoCreateBusiness.GetReplaceAsync`（L2056）直接使用`List<T_PPD_Prod_Replace_Master>`类型读取，确认与生产链PPM012同一张源表；SQL拼接系统性问题新增三个实例（`MRP_CalculateDataAop._SaveMRPCalcLog`L430-433、`SaveData`结尾日志写入L982-995、`PPM022_MpsMrpDemandBusiness.GetQueryWhereSql`L253-304），累计已在质量模块（QMM010/030/040）、计划模块（PPM015/PPM020/PPM022）多处出现。

### 财务链（v4.0已闭环，四组八册：凭证与结账/应付单与付款单/资产卡片与资产变动/资产折旧。ARM应收已在销售链完成，不重复）

- **凭证GLM013/凭证模板GLM015/期间结账GLM042/结转损益GLM040（2026-09-06已核实）**：**"公式"在本系统里已确认有三种不同含义，不能相互类推**——计划模块PPM015的Formula只做文字预览不计算；GLM015的`FormulaHandle`把UI拼的过滤条件JSON编译成真实SQL WHERE子句（`fBillFilterSql`/`fScopeFilterSql`/`fAccFilerSql`），控制"筛选哪些业务数据"而不是"怎么算金额"；GLM040的`GenerateVoucherObjAsync`才是本组唯一能在C#里看到"金额怎么算"的完整实现——三种"公式"分别是文字预览、SQL筛选条件、真实金额计算，看到"公式引擎"字眼不能预设是哪一种；**凭证生成确认存在三条独立路径**：①`VoucherService.GenVoucherByVchTpl`（模板+批量范围，调存储过程`SP_FI_GenVoucher_ByVchTpl`）②`GenVoucherByBill`（表单代码+单据ID，调`SP_FI_GenVoucher_ByBill`）③GLM040结转损益自己的C#直接组装路径——前两条的金额计算逻辑在存储过程内不可见（知识边界），最终都收口到GLM013的`GenerateVoucher`（Add+Audit循环）；`ValidationPipeline`（GLM013）真实生效，非死代码——`CommonService.cs`用它组装Add/Update的8步校验和Audit的7步校验，`AddAop.Before`确认调用；**正面案例**：GLM042的`EndOfPeriodClose`是完整事务包裹多表更新的实现（对照INV003调拨缺事务包裹的技术风险）；新发现"业务凭证"（`T_Fi_BasVoucher_Master`）与"总账凭证"是两层概念，删除总账凭证会解绑业务凭证的`fIsBuildGLVch`标记，BasVoucher自身机制未展开，留白标注；GLM013.Delete（L725-730）用字符串插值拼SQL更新`T_Fi_BasVoucher_Assist`，是SQL拼接系统性问题的又一实例（财务模块第一例）。
- **正式应付APM001/其他应付APM002/付款单APM003/其他付款单APM004（2026-09-06已核实，与应收侧ARM不对称）**：**应付侧不是ARM式"暂估→正式"两层结构，是两条互斥入口**——`PUM020_PurchaseInvoiceBusiness.TransferPayAble`（L1779-1867）按`fIsUpdQty`分岔：存货类走`SettledInvoice`结算路径，最终`UpdateAPBill`就地更新既有暂估应付`APM008_APBill`，不生成第二层；费用类（`fIsUpdQty==false`且`fIsChkToARBill==true`）直接调`GenPayAble`（L1869-1919）新增并自动审核一张`APM001_PayAble`，全程没有暂估阶段——两条路径永不交叉，讲解时不能套用应收侧"ARBill暂估→ARAble正式"的两层框架；**付款核销机制不对称**——APM001.Audit()（L172-241）在`fDealingsSrcType=="6"`时真实调用`OffsetCommon.ExecuteAutoOffset`自动核销预付款；但APM003（付款单）.Audit()（L195-234）的自动核销代码块**整段被注释**（L218-231），只把参数包进`result.response`返回，不实际执行——付款单正常审核不会自动核销，对照ARM004收款单"红冲后自动核销"是活跃机制，这里是停用的；**APM004比预期更独立**——`UnAudit`零校验直通基类，`DoAction`没有`RedReversal`/`TransferPayBill`，全仓库确认`APM002_OthPayAble`下没有`TransOrder`目录，**APM002↔APM004之间没有对等的转单基础设施**（对照APM001↔APM003有明确的`APM001TransPayBillFilter`+`TransferPayBill`+预付款抵扣三件套），高置信度推断APM004是独立手工录入单据，不是APM002的正式下游；**"表结构跨项目重复声明"新实例**——`APM003_PayBillGroup`/`APM003_PayBillMro`是本体声明，`APM004_OthPayBillGroup`/`APM004_PayBillMro`是本地重复声明，均指向同一张物理表`T_APD_PayBill_Group`/`T_APD_PayBill_Mro`，`APM004_PayBillMro.cs`类注释直接写"APM003_PayBillMro"（复制粘贴痕迹未改）；`APM001TransPayBillFilter`转单条件里嵌着"可转付款金额=未付金额−采购订单行未抵扣预付款余额"的预付冲抵内控规则；**知识边界**：`APM008_APBill`自己的TransOrder过滤器叫`APM008TransInvoiceFilter`（转发票方向），暂估应付如何走向APM003付款单选单未在本组代码范围内确认，留白标注。
- **资产卡片AAM009/变动AAM010/新增减少方式AAM005/减少AAM012/租赁AAM011（2026-09-07）**：AAM009自身的`OperateCardAlter/Reduce/Rent`（L653-677分发）是纯内存直改端点（`[SugarTable("","ZURU_ERP")]`不落库），与AAM010/012各自独立实现的`UpdateFACard`（走Add→Audit→Post正式生命周期+凭证）是**两套并行、互不调用的维护路径**，同属PPM034/ADM025那类"绕过正式Business层"风险；AAM005是纯配置表（自关联树形，Add内部自动Audit）；`fDealingsSrcType="12"`资产租金源头在AAM011L686，与ARM004事实对应；AAM010.Post凭证生成失败时catch吞掉仍返回success，是潜在"变动生效但漏生成凭证"风险点。
- **资产折旧AAM097/AAM007（2026-09-07）**：折旧算法是**真实动态表达式引擎**（"公式"第三种含义，区别于PPM015文字预览、GLM015编译SQL筛选）——`AAM003_AssetDeprMethod_Item.fFormulaContent`存公式文本，`FACardCommon.CalculateFormula`反射替换字段值后交`DataTable.Compute`求值，结果反射写回；**AAM009的`CardDeprt.cs`与折旧无关，是命名撞车**——管的是卡片使用部门（Department）而非折旧（Depreciation），纠正上一组"同名可能有关系"的预期；凭证归集复用GLM013机制（`GenVoucherByBill`，金额在存储过程内不可见）；风险：`AsyncDeprAccrualMultiOrg`事件总线未启用时静默返回success但未计提。

### 成本链（v4.0已闭环，十组：标准成本报价与工作台/标准成本要素配置与比较/存货核算基础配置/存货核算业务单据/存货核算引擎/实际成本基础配置/分摊标准与成本项/工作台与生产数据采集/实际成本引擎ZURU_FPHS/标准成本引擎与结算钩稽）

- **标准成本报价FCM001/工作台FCM002（2026-09-07）**：两者共享"标准成本"名字但**完全独立无数据关联**（`T_Co_StdCost_Quote`只被FCM001引用）；FCM001的`MockCost`只累加材料成本，人工/机台/其他成本字段落库但从未参与汇总，是功能缺口非设计；FCM002真正计算调独立引擎`StdCost_Core.Calculator.CalcStdCost`，数据来自存储过程`SP_CSTD_GetStdCostData`，与FCM001无关，算法内部/存储过程细节C#不可见（知识边界，同MRP引擎）；SQL拼接系统性问题在成本模块首次出现（`SyncAWS`跨库DELETE字符串插值、`_SaveMRPCalcLog`日志内容拼进exec语句），累计已跨质量/计划/财务/成本四模块；FCM001残留"房建-墙"默认单据名等非电机行业模板痕迹，已如实标注非案例数据。
- **标准成本要素配置FCM003-006/管理FCM007/对比FCM008（2026-09-07）**：FCM003-006四张配置表喂给`StdCost_Core.Calculator`（聚合在存储过程`SP_CSTD_GetStdCostData`内不可见）；FCM004月度平均价（`fSrcTypeCode`6/7）在C#层直接拦截"暂无此价格"，是未完工功能非bug；FCM007是运算结果落地形态（不落库），标准成本=材料+人工+制造+委外+管理+销售+财务七要素，`fSaleFee`销售费用本组找不到输入来源，留白；FCM007的`PurchaseCostItem`/`SubPartCostItem`字段结构100%相同但非重复代码，靠外购/自制上下文区分；FCM008对比表功能未落地（无DoAction、Business层无写入调用点）；**死代码新变体（第五种形态）**：FCM008注释引用的`AddAop`/`UpdateAop`类文件在模块目录下根本不存在——"死引用不存在的文件"；`FCM_PriceModifyParam`在FCM004/005各自独立声明一份，字段相同，DTO层跨模块重复声明又一例。
- **存货核算业务单据FCM015/022/023/024/026/027/028/030（2026-09-08）**：加权平均等取价策略不在FCM026/027/028/030自己的Business文件里，全部委托共享类`ZURU_ERP.Base.BusinessCommon.FCM.HS.HSPriceHelper`（九种批量取价策略：最新采购订单价/最新采购价/期初加权平均价/最新入库价/最新出库价/暂估价/市场价/生产计划价/调拨转出价），四张单据是薄壳调用者；`HSPriceHelper`与下一组`ZURU_STKHS`是否同一套东西未确认，留白；**真实逻辑bug**：FCM023采购费用分摊`AssignmentHandle.cs`（L94-95）算出的权重过滤条件`matchedStock`算完没用上，最终传入未过滤全集；`totalWeight<=0`时该应付单被静默跳过分配，不报错；`FCM026_InStkCostHSBusiness.cs`L216新增SQL字符串插值实例。
- **存货核算引擎ZURU_STKHS（2026-09-08）**：与上一组的`HSPriceHelper`**无关联**（双向grep均无引用），是两套独立取价机制；"AC"=实际成本（源码注释确认，非猜测）；加权平均核心算法在`StkOutInSeqCalc`，滚算出入序列而非按批精确匹配；**非纯内存引擎**——`ACCalcHandleService`/`CalcHandleService`/`PreCalcService`持有外部传入的`ISqlSugarClient`真做DB查询，与`ZURU_MRP`（纯内存）不同类型的引擎；`ACCalcHandleService.cs`单向引用`FCM096`（一键自动核算）命名空间但反向grep找不到FCM096调用STKHS的代码，触发入口不在本组代码范围，留白，**同时提醒下一组核实FCM096是否也有类似ADM025的重复路径风险**；`ZURU_FPHS`与本引擎的`FPCostCalc`/`CalcHandleService`撞名但确认各自独立（依赖不同），非重复声明错误。
- **实际成本基础配置FCM033/038/040/041/042/043/044/045/046（2026-09-08）**：FCM038/040不是重复声明，是**同一个C#实体类`COFPCostExpRel`被两个独立项目共用**（`fApplyFun`区分1=COFP/0=COHS，序号池各自独立取MAX+1）；FCM045期初锁定判定查`T_Fi_SysPara`（`fFinTypeCode=="CO"`+`fKey=="IsEndInitial"`）而非自己表字段；FCM045.Delete是参数化SQL级联四表删除，本模块少见的正面案例；FCM038/040.Update先执行后校验唯一性，冲突时已落库仅接口报错；FCM043/044/045的`AddAop`特性注释是代码生成器脚手架从未启用，不是"曾经活的AOP被停用"死代码，是第六种死代码形态（生成器默认模板从未启用）。
- **分摊标准与成本项FCM034/035/036/037/047/048/049/052（2026-09-08）**：分摊标准层级为FCM034（定义，`fCalcExpress`可引用其他标准组合运算）→FCM052（落到具体成本中心/活动的数据值）；FCM047（成本中心互相分摊）在`fAllocClass==10`时有真实DFS图算法防呆环；FCM048/049（分类/在制品分摊）无闭环校验，因分摊对象不会形成循环；FCM035成本项通过`fCostMstID`挂在FCM036成本主档下，但FCM036.Add/Update显式清空`lstItem1`（"细表不更新"），两者保存流程是独立入口；FCM037是成本子要素↔物料平行对照表，非层级关系；**"公式"第四种含义**：`fCalcExpress`是跨记录ID引用，真正求值在下一组`ZURU_FPHS`（本组代码里没有求值逻辑）；**新风险**：FCM034自带的`ValidateExpressionWithDetails`语法校验器（`CalcHandle.cs`L19-70）没有任何调用点，可保存语法错误的公式；FCM052唯一性校验在Update已落库之后才执行。
- **工作台与生产数据采集FCM031/050/051/053/054/055/056/057/058/060/061/062（2026-09-08）**：**FCM031不是运算触发器**（全部方法纯直通`_businessBase`，零自定义逻辑）——**真正的一键运算触发器是`FCM096_OneKeyAutoCOHS.DoFCMEventAsync`**（呼应存货核算引擎那组"ACCalcHandleService单向引用FCM096但找不到调用回来"的留白，这次确认FCM096是主动发起方，不是被调用方），调存储过程`SP_CoHS_GetRunBatchNo`生成批次后用`ITaskCoordinator.Run/RunNodes`按10个编号步骤（11/12/21/22/31/41/51/61/71/81=存货数据准备→产品成本数据准备→零成本处理→费用分摊→存货核算→成本计算→差异调整→生成凭证→期末对账→期末结账）分派，节点绑定的具体类未逐一验证，留给下一组核实；本组12模块都是步骤11/12/22的输入采集层，不是运算本体；`fCalcExpress`求值确认在`ZURU_FPHS.CalcExpressService.cs`（与上组留白吻合）；费用链：FCM060配置→FCM061执行（调`usp_CollectExpenseFromGL`从总账取数）→FCM062汇总费用池喂给FCM034分摊标准；FCM031无Actions目录却注释引用不存在的`AddAop`（死代码第五形态又一例）；FCM053/054两套几乎全同构校验代码独立维护非共享。
- **实际成本引擎ZURU_FPHS（2026-09-08，纠正"实际成本引擎"这个命名的误导）**：FCM096十步骤真实绑定（`FCM096_JobService.cs`确凿证据）——11存货准备/31采购核算→`STKHS_Core.CalcHandleService`；**41成本核算→`STKHS_Core.ACHS.ACCalcHandleService`（不是FPHS！）**；**22费用分摊→`FPHS_Core.CalcHandleService`（FPHS唯一被调用的步骤）**；其余步骤走自有逻辑不调外部引擎——**"实际成本引擎"这个归类名容易误导，FPHS实际只管费用分摊，成本核算本体在STKHS**；`CalcExpressService`求值是手写词法分析+调度场算法+后缀求值器（不是`DataTable.Compute`），"公式"第五种实现方式；引擎除`CalcHandleService.cs`外纯内存，DB读写收口在该文件调存储过程`SP_COHS_ExpAlloc*`系列；核心算法是`CalcAllocExp_NonProd→AuxProd→BasicProd→FixedWO`三级瀑布分摊；`CalcHandleService.cs`L242/277新增SQL字符串插值实例。
- **标准成本引擎ZURU_StdCost/结算钩稽FCM095/一键核算FCM096（2026-09-08，成本链收尾）**：`StdCost_Core.CalcStdCost`分InitData（读数验证挂接BOM/物料/成本要素字典，自制件必须有BOM）→核心计算→SaveData三步，纯内存运算结束显式`GC.Collect()`；**FCM096重复触发风险排查结论：不存在**（`ITaskCoordinator`/`ACCalcHandleService`/`StdCost_Core.Calculator`全仓库确认唯一调用点，`DoFCMEventAsync`自带并发锁`fRunStatus=="1"`硬拦截）——**本轮重写第一个验证"自动化机制干净无重复执行风险"的正面案例，与ADM025形成对比，不是所有"一键自动化"模块都有重复路径风险，此风险不能一概而论必须逐个验证**；FCM095是被动日志表，全部方法零自定义逻辑纯CRUD空壳，不做计算；FCM096的10步状态数据库+Redis双写，短暂不同步是潜在小风险。
- **存货核算基础配置FCM010/011/012/013/014/017/018/019/020/021（2026-09-07）**：三把独立期间锁并行不重叠——FCM021存货核算结账（`fIsCalcOver`+调存储过程`USP_BatchSettlementHS`，写`fFinTypeCode="HS"`总账余额）≠GLM042总账结账≠FCM017库存冻结（`T_Sys_Period_Status`，MM模块状态98，Handle在`ZURU_ERP.Base.BusinessCommon\FCM\FCM017\`不在模块本地目录）；FCM018启用范围按`fAcctSystemID`会计核算体系整体开关，不能按物料类别分别控制，且本身是不落库的空表名视图；FCM020发现第六个SQL字符串拼接实例（int型风险较低）；FCM014"残值率"与AAM折旧残值率是同名不同域的真实术语撞名（退料折价vs资产报废估值），非命名撞车错误。

### 通用机制

- **暂估**：采购"货到票未到暂估应付"、销售"货走票未开暂估应收"互为镜像；冲回三方式（单到冲回/月初一次冲回/单到补差）。
- **三单匹配**：采购（订单=入库=发票）、销售（订单=出库=发票）。
- **回写机制**：下游审核/过账刷新上游fAccum累计字段，删除/反过账负数回写——**回写必须可逆**。
- **期间控制**：T_Sys_Period_Status按模块开关，业务模块先结总账后结。
- **精度**：三币（原币/本币/第二本币）各自精度字段，舍入模式MidpointRounding.AwayFromZero。
- **物理表按业务语义复用**：本系统反复出现"同一张物理表，靠一个判定字段区分完全不同的业务方向/角色"的设计——PUM005采购入库单与PUM006采购退货单共享`T_InvD_DocMst_PU`/`T_InvD_DocItem_PU`（靠`fTrType`区分RCT-/ISS-方向）；委外工单PPM002与普通生产工单PPM001共享`T_PPD_Work_Order`（靠`fVdrID`是否有值区分）；SDM出库单靠计划模式（MTO/MTS/MTR/MTP）构成的库存主键区分库存池隔离；**SDM005销售出库单与SDM006销售退货单共享`T_InvD_DocMst_SD`/`T_InvD_DocItem_SD`**（靠`fTrType`区分`ISS-SO`出库/`RCT-SO`退货，第四次出现）；**INV001其他入库/INV002其他出库/INV019报废出库三方共享`T_InvD_DocMst_Inv`/`T_InvD_DocItem_Inv`**（靠`fTrType`区分`RCT-OTH`/`ISS-OTH`/`ISS-SCR`，第五次出现，且是首次三方共表，此前四次都是两方）。五次独立出现说明这是本系统的一贯设计范式，不是个别巧合：**好处是省了大量重复表结构，代价是任何一次"这张表是干什么的"的判断都必须先看判定字段，不能只看表名；二开时改一张表的代码，必须同时考虑另一个`fTrType`分支会不会被连带影响**。

## 十、历史错误与修正记录（禁止重犯）

| 错误 | 修正 |
|------|------|
| 抛转按现行机制讲解 | 实际已注释停用——所有功能必须标注【启用/停用/半启用】 |
| 预测回冲方向讲反 | 审核生成预测、结案**扣减**未交量（清理虚增），非"归还预测池" |
| fPriceByHand可审计筛选 | IsIgnore不落库，审计只能靠日志表 |
| fAccumWastNum=报废 | 实为**累计途耗** |
| fXProdCode=供应商货号 | 落库的是fVdrProdCode |
| 红线承诺代码没做的事 | 内控一律"系统现状vs管理建议"双层表述 |
| 单册混合业务与代码 | A/B双册拆分，互链引用 |
| 一册覆盖20+节点 | 逐节点单册制，每册深挖一张（组）单据 |
| 全局精髓只沉在提示词事实库里，读者看不到 | 新增册C《全局精髓与模块关联册》，每条业务链收尾时滚动同步产出，而不是只留在提示词内部 |
| "核价单禁止反审核"写成业务规则/数据库层硬约束 | 实为前端权限位（CommonQuery里置0），后端Business层UnAudit零额外校验；讲解必须区分"前端权限拦截"与"后端逻辑拦截"两种不同的红线实现方式 |
| "CheckPricing校验被注释=取价机制部分失效" | 实际GetPricing/CheckPricing在PUM004的唯一调用点均被注释，整套十一要素自动取价已完全脱离生效路径，不是"部分失效"而是"整体死代码" |
| "抛转销售订单（CreatePuOrderAsync）已注释停用"——只读了Actions\AuditAop.cs一处就下结论 | 主流程PUM004_PurchaseOrderBusiness.cs的Audit()另有一份未注释、当前生效（fPuTypCode=="GS"+fIsTransfer+fToAccountID）；**方法论教训：判断"启用/停用"必须搜出该方法名的全部调用点/同名重复实现再下结论，不能只看第一处命中** |
| "退货通知单=PUM006_PurchaseRet"——凭单据名字猜测对应关系，没有先核对PUM008自动生成代码里Adapt的目标类型 | 真正的退货通知单是PUM014_PurReturn（PUM008不合格时Adapt到它）；PUM006_PurchaseRet其实是"采购退货单"执行单据，与PUM005共享物理表T_InvD_DocMst_PU/Item靠fTrType区分方向；**方法论教训：单据编号与中文名的对应关系必须以源码里Adapt/映射目标类型为准，不能凭单据名字面猜** |
| "结算核心逻辑=PUM021_PurchaseSettledBusiness.cs" | 真正的匹配/生成逻辑在名字叫"查询"的PUM025_PUSettledQueryBusiness.cs（3,783行），PUM021本体只是713行的CRUD外壳；**方法论教训：单据编号对应的Business文件不能只看同名文件夹，核心逻辑可能被放在名字完全不像"业务处理"的兄弟模块里，要跟着方法调用链走，不能只看文件夹命名** |
| "销售抛采购是活跃侧，采购抛销售已停用"——只看了一侧的死代码分支就下"另一侧停用"的结论 | 双向抛转各自独立实现了一份同名方法`CreatePuOrderAsync`（SDM004侧真的创建采购订单，PUM004侧的同名方法却创建销售订单，方法名是从对侧复制过来没随方向改），两侧都活，靠`fTargetNo`/来源类型互相防重复抛转成环；**方法论教训：双向联动机制里，方法名可能是从镜像方向复制粘贴来的，不能望文生义判断某个方法在做什么，必须进方法体看它实际构造的是哪个实体类型** |
| 判断代码是否生效，只看"整段代码被注释"这一种死代码形态 | INV001/INV002发现新变体："AOP特性主动注释掉+逻辑内联复制"——`[CusAction]`特性被注释导致切面不再挂载，但对应Actions切面类文件本身完好留在代码库、内容与主流程手写逻辑几乎逐行重复，形成"孤儿代码"；INV003又发现第三种形态："同一个类内部一活一死的方法对"——`CheckWarehouse.Valid_new`写好但从未被调用，只有`Valid`在生效，两个方法同时挂在一个类里，光看类名/文件名完全看不出区别；PPM006又发现第四种形态："从未实现的空白样板方法"（Post/UnPost方法体从一开始就是空的，不是"曾经活过又被注释"）；**方法论教训：本系统的死代码目前已知至少四种形态——①整段代码被注释（如PUM004的AuditAop.cs）②整个独立的`_old.cs`类文件无任何引用（如PUM004/PUM006/INV001/002/003都有）③AOP特性/挂载点被注释但类文件或方法体本身完好、甚至同一个类里活的和死的方法并存（如INV001/002的Actions切面、INV003的Valid/Valid_new、PPM003的CheckAop/NewCheckAop、PPM005的CheckAop）④方法体从一开始就是空白样板，从未实现过任何逻辑（如PPM006的Post/UnPost）。判断任何一段代码是否生效，都要独立核实"它有没有被真正调用、方法体里有没有真实逻辑"，不能因为文件存在、方法签名正常就假设它活着；**同样重要的反面提醒：PPM011的CheckAop第三次遇到类似命名的切面文件，这次却是真实生效的，不能因为前几次同类命名是孤儿就预设这次也是死代码——每一处都要独立核实，形态分类是用来提高警觉性的，不是用来批量下结论的捷径** |

## 十一、质量检查清单（产出后自检）

```
□ 每册开头内嵌菜单图+流程图（相对路径正确）
□ 菜单节点与图100%对应，流程节点有落地位置说明
□ 术语详解≥8条且逐条展开（非表格一行）
□ 财务知识模块完整（分录/准则依据/税会概念按相关性覆盖）
□ 源码引用全部带行号，功能标注启停状态
□ 字段表区分落库vs IsIgnore
□ 错误消息用源码原文（带引号）
□ 设计意图三段式完整，实操含失败分支
□ 内控"系统现状vs管理建议"双层
□ 无感叹号造势/无过度类比/无整段加粗
□ Controller每个DoAction端点有业务解释
□ 贯穿案例数据与主线订单一致
□ 册A第8节"设计总结"已产出（不再是可选项）并链接册C条目编号
□ 册B新增"跨模块影响点"已链接册C条目编号
□ 源码原文与伪代码分明标注，伪代码含【伪代码提炼】标记且未失真业务语义
□ 表名/字段名全部为真实标识符，未出现"翻译成大白话"代替真实表名的情况
□ 国内ERP对照仅作名称锚点，已标注"行业惯例对照"且未与系统真实实现混淆
□ 本链收尾时册C已同步更新（设计范式条目/模块关联图/自检清单三项均有新增）
```

---

*本提示词由九轮迭代反馈沉淀而成。资产变更（新增图片/代码重构）时更新第二、九章；标准变更时更新第四至八章并升版本号。*
