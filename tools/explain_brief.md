# 讲解撰写规范（HamPrep）

HamPrep 是美国业余无线电执照考试的刷题 app，界面是中文，题目和选项是英文原文。每道题答完以后，app 会在正确答案下面显示一段「讲解」。这份规范说明讲解怎么写。

## 输入和输出

- 输入：`work/explain/in/<batch>.json`，一组题。每题的字段：
  - `id` 题号，`q` 题干，`a` 四个选项（官方原顺序），`c` 正确选项的下标（0–3），`answer` 正确选项的原文；
  - `r`（可选）题库自带的 FCC 规则出处，如 `[97.313(a)]`；
  - `f`（可选）图号，图片在 `assets/fig/<f>.png`。写这类题之前，先用 Read 工具看图。
- 输出：每个题组（题号前 3 位，如 `T5A`）写一个文件 `work/explain/parts/<组>.json`，内容是 `{"T5A01": "讲解", ...}`。用 Python `json.dump(..., ensure_ascii=False, indent=1)` 写，避免手写 JSON 转义出错。
- 全部写完后运行 `python3 tools/explain.py join <batch>`，它会合并成 `work/explain/out/<batch>.json` 并检查：每题都有、长度、没有 Markdown、没有用字母指代选项。有问题就改，直到显示 OK。
- 拿不准的地方（怀疑官方答案有误、某个事实没把握）记到 `work/explain/notes/<batch>.md`，一题一行。

## 写法

1. **准确第一。** 讲解是给人备考用的，错的讲解比没有讲解更糟。官方答案（`answer`）就是标准答案，讲解要说明它为什么对。即使你认为官方答案有问题，也照官方答案讲，并记进 notes。
2. **计算题用 Python 验算。** 写出公式 → 代入数值 → 结果，结果要和正确选项一致（注意题目给的单位和有效数字）。不要心算后直接写。
3. **不许用字母或位置指代选项。** app 会打乱选项顺序，「选 B」「第三个选项」「答案是 C」都会错。需要提到某个选项时，用它的内容，比如「“Immediately on receiving your CSCE” 不对，因为……」或直接用中文说它的意思。
4. **中文为主，关键术语附英文。** 考试是英文的，所以第一次出现的关键术语在括号里给英文原词，如「驻波比（SWR）」「全插入（full break-in，QSK）」。单位、符号、公式照常写（V、A、Ω、MHz、E = I × R）。
5. **规则题点出规则要点。** 有 `r` 时可以写「§97.313」之类的出处；`r` 里没有的条款号，除非完全确定，否则不要写。具体的频率、功率、年限等数字，只写你确定的。
6. **适当说明干扰项。** 有容易混淆的错误选项时，用一句话说它为什么不对。「All these choices are correct」的题，逐个简短说明每项为什么成立。
7. **记忆技巧可选。** 只有真正好用时才加，单独一段，以「记忆：」开头。
8. **长度：** 一般 60–200 个汉字；简单的定义题可以更短，计算或原理题可以更长，上限 400 字符。最多 3 段（段落之间用一个 `\n`）。
9. **纯文本。** 不要 Markdown（不要 `**`、`#`、`-` 列表、反引号）。上标用 ²、³，乘号用 ×，平方根用 √。题库里的 `E2`、`I2` 这类写法其实是 E²、I²（PDF 转换时丢了上标），讲解里写成 E²、I²。
10. **每题独立成文。** 用户一次只看一道题，不能写「同上」「见前一题」。同组相似的题可以写得简短，但要各自完整。
11. **原创。** 用自己的话写，不要照搬 HamStudy、ARRL、KB6NU 或其他已有讲解的文字。

## 常见坑（复核中发现过的）

- 术语译名要准：isotropic radiator 是「各向同性辐射体」，不是「全向」（omnidirectional 才是全向）；术语拿不准时保留英文。
- 话别说太绝对：「完全不影响」「一定」这类说法，只在确实如此时用。
- 不要断言某个干扰项是「编造的」「不存在的」，只说它为什么不是本题答案。
- 题目里没有的典型数值（如末级效率约 50%）要说明是「典型值、大约」，或者干脆不写。
- 数值要和计算一致，近似时写「约」，别把 38.5 写成 38。

## 示例

T5D01 · What formula is used to calculate current in a circuit? → `I = E / R`

> 欧姆定律（Ohm's Law）：E = I × R，E 是电压（伏特），I 是电流（安培），R 是电阻（欧姆）。求电流就两边同除以 R，得到 I = E / R。选项里的 E2 是 E²，属于功率公式 P = E² / R，不是求电流的。\n记忆：画一个三角形，E 在上，I 和 R 在下，遮住要求的量，剩下的就是算法。

T1C10 · How soon after passing the examination for your first amateur radio license may you transmit…? → `As soon as your operator/station license grant appears in the FCC’s license database`

> 第一次考执照的人，要等 FCC 把执照授予（license grant）登进它的执照数据库（ULS）才能发射。考场发的 CSCE 只是考试合格证明，只有已经持照、考试升级的人才能凭它临时使用新权限；FCC 也不再默认邮寄纸质执照；ARRL 网站不是官方记录。

E7B01 · For what portion of the signal cycle does each active element in a push-pull, Class AB amplifier conduct? → `More than 180 degrees but less than 360 degrees`

> 放大器按每个有源器件在一个信号周期里导通多少度来分类（class）：A 类导通 360°（整个周期），B 类 180°（半个周期），C 类不到 180°。AB 类介于 A 和 B 之间，每个器件导通超过 180° 但不到 360°。推挽（push-pull）电路的两个器件各管半周再多一点，交接处有重叠，可以减轻 B 类的交越失真（crossover distortion）。

G2C01 · Which of the following describes full break-in CW operation (QSK)? → `Transmitting stations can receive between code characters and elements`

> 全插入（full break-in，简称 QSK）是指发报时在点划之间、字符之间的空隙里就能收听，对方随时可以插进来打断。“BK” 是交换发言权的程序信号，和 QSK 是两回事；每次手动切换收发正是 QSK 要省掉的操作；用不用自动电键也和 QSK 无关。

## 复核（第二轮）

每批写完后，由另一个没参与撰写的人逐题复核：

1. 对照题目、官方答案和图，确认讲解在技术上正确，和官方答案一致；计算题用 Python 独立重算一遍；条款号、频率、功率、年限等事实，没把握的删掉或改成不带具体数字的说法；对干扰项的说法也要对。
2. 再按上面「写法」逐条检查：没有字母指代、中文通顺、术语和英文对得上、每题独立成文。
3. 改 `work/explain/parts/<组>.json`（用 Python 读写），改完运行 `python3 tools/explain.py join <batch>`，直到 OK。只改错误和确实不清楚的地方，不为了换个说法而重写。
4. 每处修改记到 `work/explain/review/<batch>.md`，一行一条：`题号：问题 → 改法`。
