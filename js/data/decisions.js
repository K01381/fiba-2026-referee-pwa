/**
 * FIBA 2026 v1.1 现场判罚决策树
 * 每条路径输出：判定结论 / 条款 / 罚则 / 进攻钟设置 / 是否计入驱逐累计
 * `to` 以 '@' 开头表示指向 outcomes 中的结论键，否则指向下一个 step id。
 */

export const DECISION_CATEGORIES = [
  { id: 'all', label: '全部情形' },
  { id: 'violation', label: '违例' },
  { id: 'foul', label: '犯规' },
  { id: 'clock', label: '计时与球权' },
  { id: 'irs', label: '回放与挑战' },
];

export const DECISIONS = [
  {
    id: 'traveling', title: '带球走（走步）', category: 'violation', article: 'Art. 25', changed: false,
    badge: '高频', hint: '先锁定「获球时刻」，再看脚步触地顺序与中枢脚。建议抓拍慢放。',
    start: 's1',
    steps: {
      s1: {
        q: '持球队员当时处于什么状态？',
        options: [
          { label: '静止站立接球 / 收球', to: 's2' },
          { label: '行进间接球或运球结束后收球', to: 's3' },
          { label: '倒地、滑行或坐在地上持球', to: 's4' },
        ],
      },
      s2: {
        q: '开始运球前，中枢脚是否抬起？或传球/投篮时球离手前是否有脚落回地面？',
        options: [
          { label: '是（中枢脚先抬 / 球离手前落回）', to: '@travel' },
          { label: '否，中枢脚保持在原接触点', to: '@legal' },
        ],
      },
      s3: {
        q: '收球后是否超过两步，或在第二步后抬起中枢脚？',
        options: [
          { label: '是（3 步以上 / 中枢脚移动 / 拖步）', to: '@travel' },
          { label: '否，两步内完成停步、传球或投篮', to: '@legal' },
        ],
      },
      s4: {
        q: '持球倒地后是否继续滚动或试图站起？',
        options: [
          { label: '是（滚动 / 持球起身）', to: '@travel' },
          { label: '否（仅滑行停下，或躺/坐持球）', to: '@legal' },
        ],
      },
    },
    outcomes: {
      travel: {
        verdict: '带球走违例', article: 'Art. 25.1.2 / 25.2.1 / 25.2.2',
        penalty: '对方在违例最近地点掷球入界（不得直接置于篮板正后方）',
        shotClock: '按 Art. 29.2.3/29.2.4 处理：对方后场发球 24 秒，前场发球 14 秒',
        severity: 'violation', note: '走步属违例，不计个人犯规、不计全队犯规。',
      },
      legal: {
        verdict: '合法移动，比赛继续', article: 'Art. 25.1 / 25.2',
        penalty: '不吹罚', shotClock: '继续当前计数', severity: 'legal',
        note: '收球步（step 0）不计入两步限制；中枢脚抬起可在球离手前投篮/传球。',
      },
    },
  },
  {
    id: 'dribble', title: '二次运球 / 携带球', category: 'violation', article: 'Art. 24', changed: false,
    badge: '高频', hint: '观察双手同时触球、球在手中停顿、或托球行进的瞬间。',
    start: 's1',
    steps: {
      s1: {
        q: '队员在运球过程中出现了哪种动作？',
        options: [
          { label: '双手同时触球 / 球停于手中后又继续运球', to: '@double' },
          { label: '手置于球下方托球 carry 行进', to: '@carry' },
          { label: '球离手后被对方封盖或漏接，随后重新获球', to: '@legal' },
        ],
      },
      s2: { q: '确认球是否曾触及地面或另一名队员？', options: [{ label: '是', to: '@legal' }, { label: '否', to: '@double' }] },
    },
    outcomes: {
      double: {
        verdict: '二次运球违例', article: 'Art. 24.2.1 / 24.2.2',
        penalty: '对方在最近地点掷球入界', shotClock: '对方后场 24 秒 / 前场 14 秒',
        severity: 'violation', note: '运球在双手同时触球或球停于手中时即结束。',
      },
      carry: {
        verdict: '携带球违例', article: 'Art. 24.2.2',
        penalty: '对方在最近地点掷球入界', shotClock: '对方后场 24 秒 / 前场 14 秒',
        severity: 'violation', note: '不得将手置于球下方托球从一个位置带到另一位置。',
      },
      legal: {
        verdict: '合法，不判违例', article: 'Art. 24.2.3 / 24.2.4',
        penalty: '比赛继续', shotClock: '继续当前计数', severity: 'legal',
        note: '漏接、封盖、抢断、连续投篮、打篮板后接球通常不构成二次运球。',
      },
    },
  },
  {
    id: 'outofbounds', title: '球出界与球权归属', category: 'violation', article: 'Art. 23', changed: false,
    badge: '高频', hint: '注意：界线本身属于界外；踩线即为出界队员。',
    start: 's1',
    steps: {
      s1: {
        q: '球出界前最后触及谁？',
        options: [
          { label: '进攻队队员（含持球踩线）', to: '@a' },
          { label: '防守队队员', to: '@b' },
          { label: '双方同时触及 / 无法判定', to: '@held' },
        ],
      },
    },
    outcomes: {
      a: {
        verdict: '进攻队出界违例 → 防守队球权', article: 'Art. 23.2.1',
        penalty: '防守队在出界地点最近处掷球入界（不得直接位于篮板正后方）',
        shotClock: '防守队后场 24 秒 / 前场 14 秒', severity: 'violation',
        note: '若进攻队在后场掷球入界且其 8 秒尚未用尽，8 秒连续计算剩余时间（Art. 28.1.3）。',
      },
      b: {
        verdict: '防守队使球出界 → 进攻队球权', article: 'Art. 23.2.1',
        penalty: '进攻队在出界地点最近处掷球入界',
        shotClock: '后场 24 秒；前场时若原钟 ≤13 秒重置为 14 秒，≥14 秒则继续（Art. 29.2.2）',
        severity: 'violation', note: '注意 Art. 29.2.2 的 14 秒条件，不是无条件重置。',
      },
      held: {
        verdict: '争球 / 交替拥有', article: 'Art. 12.4 / 23.2.2',
        penalty: '按交替拥有箭头方向掷球入界', shotClock: '24 秒（后场）/ 14 秒（前场）',
        severity: 'violation', note: '开赛跳球之后不再重新跳球。',
      },
    },
  },
  {
    id: 'threesec', title: '3 秒钟违例', category: 'violation', article: 'Art. 26', changed: false,
    badge: 'FIBA 无防守3秒', hint: '双脚均出限制区才算离开；注意投篮与脱离例外。',
    start: 's1',
    steps: {
      s1: {
        q: '该队是否在前场控制活球，且比赛计时钟正在运行？',
        options: [{ label: '是', to: 's2' }, { label: '否（如死球、投篮已离手）', to: '@legal' }],
      },
      s2: {
        q: '进攻队员在对方限制区内连续停留是否超过 3 秒？',
        options: [{ label: '是', to: 's3' }, { label: '否', to: '@legal' }],
      },
      s3: {
        q: '是否存在允许情形？',
        options: [
          { label: '正试图离开限制区', to: '@legal' },
          { label: '本人或队友投篮，球已离手/正离手', to: '@legal' },
          { label: '区内停留不足 3 秒即运球切入投篮', to: '@legal' },
          { label: '均无，已停留超过 3 秒', to: '@three' },
        ],
      },
    },
    outcomes: {
      three: {
        verdict: '3 秒钟违例', article: 'Art. 26.1.1 / 26.1.3',
        penalty: '对方在违例发生地点最近处前场掷球入界', shotClock: '对方 14 秒',
        severity: 'violation', note: 'FIBA 不设防守 3 秒违例，与 NBA 不同。',
      },
      legal: {
        verdict: '不判 3 秒违例', article: 'Art. 26.1.2',
        penalty: '比赛继续', shotClock: '继续当前计数', severity: 'legal',
        note: '确认双脚是否都已在限制区外（Art. 26.1.3）。',
      },
    },
  },
  {
    id: 'fivesec', title: '紧密防守 5 秒', category: 'violation', article: 'Art. 27', changed: false,
    badge: '', hint: '防守者须在 ≤1 m 且保持合法防守位置（面向、双脚触地）。',
    start: 's1',
    steps: {
      s1: {
        q: '防守队员是否在 ≤1 m 处保持合法防守位置？',
        options: [{ label: '是', to: 's2' }, { label: '否（背对、未建立合法位置或距离 >1 m）', to: '@legal' }],
      },
      s2: {
        q: '持球队员是否在 5 秒内未传球、未投篮、也未开始运球？',
        options: [{ label: '是', to: '@five' }, { label: '否', to: '@legal' }],
      },
    },
    outcomes: {
      five: {
        verdict: '5 秒钟违例', article: 'Art. 27.2',
        penalty: '对方在最近地点掷球入界', shotClock: '对方后场 24 秒 / 前场 14 秒',
        severity: 'violation', note: '开始运球即终止 5 秒计数；漏接后重新持球不重置计数。',
      },
      legal: { verdict: '不判违例', article: 'Art. 27.1', penalty: '比赛继续', shotClock: '继续当前计数', severity: 'legal', note: '' },
    },
  },
  {
    id: 'eightbackcourt', title: '8 秒与球回后场', category: 'clock', article: 'Art. 28 / 30', changed: false,
    badge: '', hint: '运球推进须「双脚 + 球」全部进入前场才算过中线。',
    start: 's1',
    steps: {
      s1: { q: '场上发生的是哪种情形？', options: [
        { label: '后场控球超过 8 秒仍未进入前场', to: '@eight' },
        { label: '已在前场确立球控制后，球又回到后场', to: 's2' },
        { label: '同队后场掷球入界，8 秒是否重新计算？', to: '@eightcont' },
      ] },
      s2: { q: '是否属于「前场起跳、空中获得新的球队控制后落于后场」？', options: [
        { label: '是（例外）', to: '@legal' },
        { label: '否（前场最后触球、后场首先触球）', to: '@backcourt' },
      ] },
    },
    outcomes: {
      eight: {
        verdict: '8 秒钟违例', article: 'Art. 28.1.1 / 28.1.2',
        penalty: '对方在前场掷球入界（不得直接在篮板正后方）', shotClock: '对方 14 秒',
        severity: 'violation', note: '运球队员双脚与球均完全进入前场，才算进入前场。',
      },
      eightcont: {
        verdict: '8 秒连续计算，不重置', article: 'Art. 28.1.3',
        penalty: '告知掷球队员 8 秒剩余时间', shotClock: '按剩余时间继续', severity: 'info',
        note: '适用：球出界、本队受伤、本队技术犯规、争球、双方犯规、均等罚则抵消后由同队在后场掷球入界。',
      },
      backcourt: {
        verdict: '球回后场违例', article: 'Art. 30.1',
        penalty: '对方在前场违例地点最近处掷球入界', shotClock: '对方 14 秒',
        severity: 'violation', note: '三要件：前场确立控制 + 前场最后触球 + 后场首先触球。',
      },
      legal: { verdict: '合法，不判违例', article: 'Art. 30.1.2', penalty: '比赛继续', shotClock: '继续当前计数', severity: 'legal', note: '空中新获控制例外。' },
    },
  },
  {
    id: 'shotclock', title: '24 秒进攻钟设置', category: 'clock', article: 'Art. 29', changed: false,
    badge: '记录台速查', hint: '先判断「是否触篮圈」与「掷球入界位置」。',
    start: 's1',
    steps: {
      s1: { q: '刚发生的是哪种事件？', options: [
        { label: '投篮触及篮圈，原进攻队抢到篮板', to: '@14' },
        { label: '投篮触及篮圈，对方获得控制', to: '@24' },
        { label: '防守队犯规 / 违例，进攻队保留球权', to: 's2' },
        { label: '发生 DI / FL / GD 犯规，判前场掷球入界线发球', to: '@14' },
        { label: '攻守转换 / 对方后场掷球入界', to: '@24' },
      ] },
      s2: { q: '进攻队从何处掷球入界？原 24 秒显示多少？', options: [
        { label: '后场掷球入界', to: '@24' },
        { label: '前场掷球入界，原钟 ≥14 秒', to: '@continue' },
        { label: '前场掷球入界，原钟 ≤13 秒', to: '@14' },
      ] },
    },
    outcomes: {
      14: { verdict: '进攻钟设为 14 秒', article: 'Art. 29.2.6 / 29.2.7 / 29.2.3', penalty: '按 14 秒重置', shotClock: '14 s', severity: 'info', note: '前场掷球入界 / 触圈后进攻篮板 / DI、FL、GD 后前场掷球入界线。' },
      24: { verdict: '进攻钟设为 24 秒', article: 'Art. 29.1.1 / 29.2.3 / 29.2.7', penalty: '按 24 秒重置', shotClock: '24 s', severity: 'info', note: '新控球、后场发球或触圈后对方获控。' },
      continue: { verdict: '进攻钟保持原读数继续', article: 'Art. 29.2.2', penalty: '不重置', shotClock: '继续原时间', severity: 'info', note: '前场掷球入界且原钟显示 14 秒或以上。' },
    },
  },
  {
    id: 'goaltending', title: '干扰球 / 干涉得分', category: 'violation', article: 'Art. 31', changed: false,
    badge: 'F.3.3 可回放', hint: 'FIBA：球触篮圈后即为活球，防守方可以合法触球。',
    start: 's1',
    steps: {
      s1: { q: '触球时球的状态如何？', options: [
        { label: '投篮出手后、完全高于篮圈、正下落飞向篮筐或已碰篮板', to: 's2' },
        { label: '罚球飞行中、尚未触及篮圈', to: 's2' },
        { label: '球已触及篮圈（或已无进筐可能）', to: '@legal' },
      ] },
      s2: { q: '触球的是哪一方？', options: [
        { label: '防守队员', to: '@def' },
        { label: '进攻队员', to: '@off' },
        { label: '最后一次罚球中的防守队员', to: '@ft' },
      ] },
    },
    outcomes: {
      def: {
        verdict: '防守方干扰球 → 判投篮得分', article: 'Art. 31.2.1 / 31.2.4',
        penalty: '计 2 分或 3 分（或罚球 1 分），随后由对方在端线掷球入界',
        shotClock: '新进攻 24 秒', severity: 'violation',
        note: '2026 起：犯规发生后可随时用 IRS 回看是否存在干扰球（F.3.3）。',
      },
      off: {
        verdict: '进攻方干涉得分 → 不得分', article: 'Art. 31.2.3 / 31.2.4',
        penalty: '球成死球，由对方在罚球线延长部分掷球入界', shotClock: '对方 14 秒',
        severity: 'violation', note: '进攻队员触篮圈/球使球进入篮筐亦属干涉得分。',
      },
      ft: {
        verdict: '最后一次罚球防守方干扰球 → 2 类技术犯规 C2', article: 'Art. 31.2.2 / 36.3.1',
        penalty: '判罚球 1 分得分有效，再登记 C2 技术犯规：1 罚 + 对方前场掷球入界线（14 秒）',
        shotClock: '14 s', severity: 'tech', note: 'C2 不计入取消比赛资格累计（36.3.2）。',
      },
      legal: {
        verdict: '合法触球，不判干扰球', article: 'Art. 31.1.1 / 31.2.3',
        penalty: '比赛继续', shotClock: '继续或按控球变更重置', severity: 'legal',
        note: 'FIBA 关键差异：球触篮圈后即成为活球，即使球仍高于篮圈水平面也可合法触及。',
      },
    },
  },
  {
    id: 'blockingcharge', title: '阻挡 / 撞人 / 进攻犯规', category: 'foul', article: 'Art. 33 / 34', changed: false,
    badge: '核心判罚', hint: '先判断「谁先建立合法位置」及「谁非法伸展身体制造接触」。',
    start: 's1',
    steps: {
      s1: { q: '防守队员在接触发生时是否已建立合法防守位置（面向对手、双脚触地、位于进攻与篮筐之间）？', options: [
        { label: '是', to: 's2' },
        { label: '否（侧身/背对/仍在移动插入路径/双脚未着地）', to: 's3' },
      ] },
      s2: { q: '接触是否由进攻队员冲撞或非法使用肩/肘/手/摆腿造成？', options: [
        { label: '是（进攻撞人 / 清空防守）', to: '@offensive' },
        { label: '否，防守者垂直站定但发生轻微接触，进攻者已减速/转向', to: '@no foul' },
        { label: '防守者未保持垂直、向前/侧伸展身体制造接触', to: '@blocking' },
      ] },
      s3: { q: '进攻队员是否合法落脚且未非法伸展？', options: [
        { label: '是', to: '@blocking' },
        { label: '否（进攻也有非法接触）', to: '@both' },
      ] },
    },
    outcomes: {
      offensive: {
        verdict: '进攻犯规（撞人 P）', article: 'Art. 33.5 / 34.1',
        penalty: '记进攻队员 1 次个人犯规 + 该队 1 次全队犯规；不判罚球，对方掷球入界',
        shotClock: '对方后场 24 秒 / 前场 14 秒', severity: 'personal',
        note: '即使该节全队犯规已满 4 次，进攻犯规仍不罚球（Art. 42）。',
      },
      blocking: {
        verdict: '阻挡犯规（防守 P）', article: 'Art. 33.3 / 34.1',
        penalty: '记防守队员 P；按全队犯规数与是否投篮动作执行掷球入界或罚球',
        shotClock: '依 Art. 29.2.2：后场 24；前场原钟 ≤13 → 14，≥14 继续', severity: 'personal',
        note: '防守队员在进攻队员起跳后移至其腾空路径下方，亦属阻挡。',
      },
      'no foul': {
        verdict: '偶发轻微接触，不判犯规', article: 'Art. 33.1 / 33.2',
        penalty: '比赛继续', shotClock: '继续当前计数', severity: 'legal',
        note: '圆柱体与垂直原则下，轻微 incidental 接触不构成犯规。',
      },
      both: {
        verdict: '需按主要/双方犯规处理', article: 'Art. 34 / 35',
        penalty: '双方犯规：各记 P，不罚球，按交替拥有或争球时球权恢复',
        shotClock: '24 秒 / 14 秒按恢复方式', severity: 'personal', note: '',
      },
    },
  },
  {
    id: 'shootingfoul', title: '投篮犯规的罚则', category: 'foul', article: 'Art. 15 / 34', changed: true,
    badge: '2026 投篮动作', hint: '2026 起先核实投篮动作是否合法开始（前场、肩膀与球上移/连续动作收球）。',
    start: 's1',
    steps: {
      s1: { q: '按照 2026 Art. 15，被犯规时是否处于合法投篮动作中？', options: [
        { label: '是', to: 's2' },
        { label: '否（后场骗犯规、rip-through、被犯规后传球或球向远离篮筐移动）', to: '@nonshoot' },
      ] },
      s2: { q: '投篮是否命中？出手位置在哪里？', options: [
        { label: '球中篮', to: '@made' },
        { label: '未中：三分线外（不含踩线）', to: '@three' },
        { label: '未中：二分区域（含踩三分线）', to: '@two' },
      ] },
    },
    outcomes: {
      made: { verdict: '投篮命中 + 加罚 1 次', article: 'Art. 34.2.1 / 15', penalty: '得分有效（2 或 3 分），再罚球 1 次；随后对方在端线掷球入界', shotClock: '24 s', severity: 'personal', note: '被视为投篮动作中的犯规（and-one）。' },
      three: { verdict: '3 次罚球', article: 'Art. 34.2.2', penalty: '3 次罚球，随后对方端线掷球入界', shotClock: '24 s', severity: 'personal', note: '脚不得踩三分线。' },
      two: { verdict: '2 次罚球', article: 'Art. 34.2.2', penalty: '2 次罚球，随后对方端线掷球入界', shotClock: '24 s', severity: 'personal', note: '' },
      nonshoot: {
        verdict: '非投篮犯规（普通 P）', article: 'Art. 34.2.3 / 42',
        penalty: '该节全队犯规 <4：对方掷球入界；≥4：2 次罚球（控球队犯规除外）',
        shotClock: '依 Art. 29.2.2', severity: 'personal',
        note: '2026 明确：背身未转正对篮筐、后场强行起跳、rip-through 蹭接触只算普通犯规。',
      },
    },
  },
  {
    id: 'specialfoul', title: '2026 特殊犯规分流：DI / FL / GD', category: 'foul', article: 'Art. 36–39', changed: true,
    badge: '2026 重大变化', hint: '原「违体 U」已取消，按行为性质与危险程度区分 DI 与 FL。',
    start: 's1',
    steps: {
      s1: { q: '犯规动作的性质是什么？', options: [
        { label: '非正常篮球动作 / 可能造成受伤的危险动作 / 垫脚 / 挥肘 / 过猛冲撞', to: '@fl' },
        { label: '无恶意但以非必要接触破坏快攻、阻止推进或节末停表', to: '@di' },
        { label: '严重暴力、打架或严重违反体育道德', to: '@gd' },
        { label: '无身体接触的言语/行为不当、假摔、延误比赛', to: '@tech' },
      ] },
    },
    outcomes: {
      di: {
        verdict: '阻断犯规（DI）', article: 'Art. 37.1 / 37.2',
        penalty: '记 P + DI；非投篮：2 罚 + 前场掷球入界线；投篮中：投中加 1 罚，未中 2/3 罚 + 前场掷球入界线',
        shotClock: '14 s（Art. 29.2.6）', severity: 'special',
        note: 'DI 计入个人与全队犯规，但【不计入取消比赛资格累计】；2 次 DI 不驱逐（总犯规满 5 仍离场）。',
      },
      fl: {
        verdict: '恶意犯规（FL）', article: 'Art. 38.1 / 38.2 / 41.4',
        penalty: '记 P + FL；非投篮：2 罚 + 前场掷球入界线；投篮中：投中加 1 罚，未中 2/3 罚 + 前场掷球入界线',
        shotClock: '14 s（Art. 29.2.6）', severity: 'eject',
        note: 'FL【计入取消比赛资格累计】：2 次 FL、或 1 次 FL + 1 次 C1 → 驱逐。开赛跳球前发生先罚球再跳球（38.2.2）。',
      },
      gd: {
        verdict: '取消比赛资格的犯规（GD）', article: 'Art. 39',
        penalty: '立即驱逐出场；按 FL 罚则执行罚球 + 前场掷球入界线',
        shotClock: '14 s', severity: 'eject', note: '打架按 Art. 40 处理。',
      },
      tech: {
        verdict: '技术犯规（见 C1/C2 分流）', article: 'Art. 36',
        penalty: '1 次罚球 + 罚球队对方记录台对侧前场掷球入界线', shotClock: '14 s',
        severity: 'tech', note: '请使用「技术犯规 C1 / C2」决策树细化分级。',
      },
    },
  },
  {
    id: 'techfoul', title: '技术犯规分级 C1 / C2', category: 'foul', article: 'Art. 36', changed: true,
    badge: '2026 新增分级', hint: '关键区别：是否计入取消比赛资格累计。',
    start: 's1',
    steps: {
      s1: { q: '行为属于哪一类？', options: [
        { label: '不尊重裁判/记录台/对手/替补席、挑衅、煽动观众、引诱挑衅、嘲讽、遮挡视线、无接触过猛挥肘、假摔', to: '@c1' },
        { label: '故意碰球延误比赛、阻止及时发球/罚球、下半场迟到、扣篮后挂筐、末罚防守方干扰球', to: '@c2' },
      ] },
    },
    outcomes: {
      c1: {
        verdict: '第 1 类技术犯规（C1）', article: 'Art. 36.2.1 / 36.2.3',
        penalty: '1 次罚球 + 罚球队对方记录台对侧前场掷球入界线；队员 C1/C2 计入全队犯规，球队席 C1 记在主教练名下但不计入全队犯规',
        shotClock: '14 s', severity: 'eject',
        note: '计入驱逐累计：球员 2 次 C1、或 C1 + FL 被取消资格；主教练个人 2 次 C1 或球队席累计 3 次 C1 被取消资格。',
      },
      c2: {
        verdict: '第 2 类技术犯规（C2）', article: 'Art. 36.3.1 / 36.3.2',
        penalty: '1 次罚球 + 罚球队对方记录台对侧前场掷球入界线', shotClock: '14 s',
        severity: 'tech', note: '不计入取消比赛资格累计，但队员 C2 仍计入个人与全队犯规数。',
      },
    },
  },
  {
    id: 'teamfouls', title: '全队犯规与罚球状态', category: 'foul', article: 'Art. 42', changed: false,
    badge: '记录台速查', hint: '每节重新归零，第 5 次起进入罚球状态。',
    start: 's1',
    steps: {
      s1: { q: '本队本节已累计多少次全队犯规？', options: [
        { label: '0–3 次', to: '@normal' },
        { label: '4 次及以上', to: 's2' },
      ] },
      s2: { q: '刚发生的犯规属于哪种？', options: [
        { label: '非投篮的防守侵人犯规 / 技术犯规 / DI / FL', to: '@bonus' },
        { label: '控球队犯规（进攻犯规）', to: '@offense' },
        { label: '投篮动作犯规', to: '@shoot' },
      ] },
    },
    outcomes: {
      normal: { verdict: '未进入罚球状态', article: 'Art. 42.1', penalty: '非投篮侵人犯规由对方掷球入界（投篮犯规仍按 2/3 罚）', shotClock: '依 Art. 29.2.2', severity: 'info', note: '' },
      bonus: { verdict: '罚球状态：2 次罚球', article: 'Art. 42.1.2', penalty: '被犯规队员执行 2 次罚球，随后对方端线掷球入界', shotClock: '24 s', severity: 'personal', note: 'DI / FL 本身自带 2 罚 + 前场掷球入界线，不依赖全队犯规数。' },
      offense: { verdict: '控球队犯规：不罚球', article: 'Art. 42.1.3', penalty: '对方在最近地点掷球入界', shotClock: '对方后场 24 / 前场 14', severity: 'personal', note: '全队犯规数仍 +1。' },
      shoot: { verdict: '按投篮犯规执行', article: 'Art. 34.2', penalty: '投中加 1 罚，未中 2 或 3 罚', shotClock: '24 s', severity: 'personal', note: '见「投篮犯规罚则」决策树。' },
    },
  },
  {
    id: 'irs', title: '回放（IRS）与主教练挑战', category: 'irs', article: 'Appendix F', changed: true,
    badge: '2026 扩容', hint: '先确认该情形是否在允许回放清单内，再确认时间窗口。',
    start: 's1',
    steps: {
      s1: { q: '需要复核的情形是什么？', options: [
        { label: '已吹犯规后，是否存在干扰球 / 干涉得分', to: '@f33' },
        { label: '第四节或加时赛最后 2 分钟，发球防守犯规时球是否还在发球人手中', to: '@f32' },
        { label: '节末/比赛末投篮是否在比赛钟或 24 秒哨响前出手', to: '@timing' },
        { label: '主教练提出正式挑战', to: '@challenge' },
      ] },
    },
    outcomes: {
      f33: { verdict: '允许 IRS 回放（2026 新增）', article: 'Appendix F.3.3', penalty: '裁判可在犯规发生后的任何时间、比赛任何时刻启动回放确认干扰球/干涉得分', shotClock: '据复核结果确定', severity: 'info', note: '可直接改变 2 / 3 分是否计入。' },
      f32: { verdict: '允许 IRS 回放（2026 新增）', article: 'Appendix F.3.2', penalty: '仅第四节与每个加时赛最后 2 分钟，确认防守犯规瞬间球是否仍在掷球队员手中', shotClock: '若球未离手：按 DI/FL 等罚则执行', severity: 'info', note: '用于区分「停表战术犯规」与「球已离手后的犯规」。' },
      timing: { verdict: '允许 IRS 回放（时限类）', article: 'Appendix F.3', penalty: '确认出手时点与哨响先后，决定得分是否有效或 24 秒违例', shotClock: '据复核结果确定', severity: 'info', note: '应以同步计时系统与官方回放流程为准。' },
      challenge: {
        verdict: '主教练挑战程序', article: 'Appendix F.4.1 / F.4.2',
        penalty: '仅限配备 IRS 的比赛；主教练用规定手势与措辞向最近裁判明确提出并指明复核事项；FIBA 2026 通常为每场 1 次（成功与否以赛事规程为准）',
        shotClock: '据复核结果确定', severity: 'info',
        note: 'F.4.2：部分 IRS 时间限制不适用于教练挑战；2026 新增的 F.3.2 / F.3.3 情形同样纳入挑战范围。',
      },
    },
  },
];
