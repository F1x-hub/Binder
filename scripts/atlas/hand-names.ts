/**
 * Английские имена тренеров и энергий, которых не найти по парам карт: у сетов эпохи Sun & Moon Тайваня и КНР пары
 * с японскими нет, у части корейских карт имя записано иначе. Имена сверены по тексту карты с английскими базами.
 * Китайские — упрощёнными знаками: традиционные переводит таблица OpenCC.
 */
const parse = (text: string): Array<[string, string]> =>
  text.split(/\n|;/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const at = line.lastIndexOf('=');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  });

export const CHINESE: Array<[string, string]> = parse(`
可可=Koko; 捷朵=Jett; 古历=Grisham; 能量再利用=Energy Recycler; 古兹马=Guzma; 竹兰=Cynthia; 莉莉艾=Lillie; 重置印章=Reset Stamp; 救援担架=Rescue Stretcher
宝可梦通信=Pokémon Communication; 大地容器=Earthen Vessel; 对战会员通行证=Battle VIP Pass; 讲究头带=Choice Band; 哈乌=Hau
友好宝芬=Buddy-Buddy Poffin; 双重无色能量=Double Colorless Energy; 招式学习器 进化=Technical Machine: Evolution; 暗黑补丁=Dark Patch
进化熏香=Evolution Incense; 格拉吉欧=Gladion; 琉琪亚的展现=Lisia's Appeal; 莉佳的款待=Erika's Hospitality; 水补丁=Aqua Patch
打火石=Fiery Flint; 游客=Sightseer; 观光客=Sightseer; 熔接工=Welder; 露莎米奈=Lusamine; 黑连的关照=Cheren's Care; 熔岩瀑布之渊=Magma Basin
欧尼奥=Allister; 波普菈=Opal; 亚洛=Milo; 库库伊博士=Professor Kukui; 潺潺之丘=Brooklet Hill; 祈愿接力棒=Wishful Baton; 呐喊队手下=Team Yell Grunt
电气能量管=Electropower; 电气力量=Electropower; 越野自行车=Acro Bike; 捕网球=Net Ball; 场地吹风机=Field Blower; 空木博士的指导=Professor Elm's Lecture
卡奇=Kiawe; 电次=Volkner; 小枫与小南=Tate & Liza; 枫与南=Tate & Liza; 基本妖能量=Fairy Energy; 茉莉=Mina; 索妮亚=Sonia; 碧珂=Wicke
竹兰&嘉德丽雅=Cynthia & Caitlin; N的构想=N's Plan; 阿克罗玛的执念=Colress's Tenacity; 宝可梦中心的姐姐=Pokémon Center Lady; 坚硬束带=Rigid Band
招式学习器 退化=Technical Machine: Devolution; 正辉的传输=Bill's Transfer; 风暴山脉=Stormy Mountains; 馈赠能量=Gift Energy; 潮漩扇=Fan of Waves
卡芜=Kabu; 以太乐园保护区=Aether Paradise Conservation Area; 水莲=Lana; 阿塞萝拉=Acerola; 越橘=Grimsley; 钢铁平底锅=Metal Frying Pan; 大姐姐=Beauty
贵重球=Cherish Ball; 神秘宝藏=Mysterious Treasure; 神秘珍宝=Mysterious Treasure; 逃脱滑板=Escape Board; 风露=Skyla; 菜种=Gardenia; 交替泳圈=Switch Raft
冲刺腰包=Dashing Pouch; 飞奔腰包=Dashing Pouch; 霍米加=Roxie; 黑带=Karate Belt; 讲究头盔=Choice Helmet; 格斗道场=Martial Arts Dojo; 大吾的决断=Steven's Resolve
青绿的战略=Blue's Tactics; 赤红的挑战=Red's Challenge; 碧蓝的探索=Green's Exploration; 古兹马&哈拉=Guzma & Hala; 玛奥&水莲=Mallow & Lana; 常青森林=Viridian Forest
北尚与南厦=Ingo & Emmet; 宝可梦发烧友俱乐部=Pokémon Fan Club; 宝可梦培育家=Pokémon Breeder; 伙星=Mars; 马玛内=Sophocles; 玛奥=Mallow; MC的热场=Emcee's Hype
青木的本领=Larry's Skill; 咒术掸子=Cursed Duster; 捕虫套装=Bug Catching Set; 锁链粘糕=Binding Mochi; 月光之丘=Moonlit Hill; 鼓励信=Letter of Encouragement
城镇百货=Town Store; 坚毅铁镐=Gutsy Pickaxe; 强夺机械臂=Snatch Arm; 逆转能量=Reversal Energy; 莉佳的邀请=Erika's Invitation; 可中奖棒冰=Lucky Ice Pop
庆祝开场乐=Celebratory Fanfare; 道馆训练家=Gym Trainer; 山谷回声喇叭=Echoing Horn; 弱点保险=Weakness Policy; 电磁雷达=Electromagnetic Radar; 反击能量=Counter Energy
球果匠人=Apricorn Maker; 球果职人=Apricorn Maker; 哞哞乳酪=Moomoo Cheese; 大阳伞=Big Parasol; 涡轮补丁=Turbo Patch; 异兽之环=Beast Ring; 冒险包包=Adventure Bag
洛托姆图鉴=Rotom Dex; 奥利薇=Oleana; 宝可梦培育家的培训=Pokémon Breeder's Nurturing; 宝可梦培育家的育成=Pokémon Breeder's Nurturing; 丽姿=Olivia; 卡希丽=Kahili
火之结晶=Fire Crystal; 吉宪=Crasher Wake; 鸣依=Rosa; 咒术之符=Spell Tag; 诅咒之符=Spell Tag; 坂木的放逐=Giovanni's Exile; 坂木的驱逐=Giovanni's Exile
被破坏殆尽的原野=Devoured Field; 计时球=Timer Ball; 诱饵球=Lure Ball; 怪兽狂=Poké Maniac; 小刚的毅力=Brock's Grit; 小刚的根性=Brock's Grit; 正辉的维修=Bill's Maintenance
联手呼唤=Tag Call; 彩虹能量=Rainbow Energy; 莉莉艾的皮皮玩偶=Lillie's Poké Doll; 娜姿的暗示=Sabrina's Suggestion; 超级宝可梦回收=Super Scoop Up; 宝可梦超级回收=Super Scoop Up
默丹=Nanu; 电视记者=TV Reporter; 松叶=Morty; 阿蜜=Jasmine; 天空之柱=Sky Pillar; 阿杏=Janine; 阿桔的陷阱=Koga's Trap; 菊老大=Clay; 赤红&青绿=Red & Blue
轮滑手=Roller Skater; 溜冰手=Roller Skater; 回转滑板=U-Turn Board; U回转滑板=U-Turn Board; 皇家蒙面人=The Masked Royal; 慢出重锤=Wait and See Hammer; 慢出锤=Wait and See Hammer
无理取闹喷雾=Tormenting Spray; 能量循环装置=Energy Recycle System; 大马拉萨达=Big Malasada; 绝处逢生药水=Last Chance Potion; 妙手回春药水=Last Chance Potion
伤害转移器=Damage Mover; 复活草=Life Herb; 宝可导航=PokéNav; 宝可领航员=PokéNav; 洛托姆图鉴 宝可搜寻镜模式=Rotom Dex Poké Finder Mode; 洛托姆图鉴 宝可搜寻镜=Rotom Dex Poké Finder Mode
毒针=Poison Barb; 伊利马=Ilima; 卡露妮=Diantha; 地底探险队=Underground Expedition; 希嘉娜=Zinnia; 月轮祭坛=Altar of the Moone; 日轮祭坛=Altar of the Sunne
魄镇=Po Town; 精神存储碟=Psychic Memory; 精神记忆碟=Psychic Memory; 柚丽嘉=Bonnie; 能量指尖陀螺=Energy Spinner; 哞哞鲜奶=Moomoo Milk; 肌力哑铃=Bodybuilding Dumbbells
小茜=Whitney; 多重转换=Multi Switch; 多重置换=Multi Switch; 全满药=Max Potion; 干劲腰带=Hustle Belt; 布尔美丽=Plumeria; 迷失四叶草=Missing Clover; 遗失的四叶草=Missing Clover
琉琪亚=Lisia; 朝蜜=Morgan; 昼珠=Dana; 夕丝=Evelyn; 夜妮=Nita; 惩戒祠堂=Shrine of Punishment
组合能量【草】【火】【水】=Unit Energy GrassFireWater; 组合能量【雷】【超】【钢】=Unit Energy LightningPsychicMetal; 组合能量【斗】【恶】【妖】=Unit Energy FightingDarknessFairy
单位能量【草】【火】【水】=Unit Energy GrassFireWater; 单位能量【雷】【超】【钢】=Unit Energy LightningPsychicMetal; 单位能量【斗】【恶】【妖】=Unit Energy FightingDarknessFairy
凿凿冰镐=Chip-Chip Ice Axe; 水莲的钓竿=Lana's Fishing Rod; 暗之石=Dusk Stone; 巨型炸弹=Giant Bomb; N的觉悟=N's Resolve; 巨大炉灶=Giant Hearth; 暗夜市=Dark City
三重加速能量=Triple Acceleration Energy; 隐秘风帽=Stealthy Hood; 隐密风帽=Stealthy Hood; 哈普乌=Hapu; 武藏与小次郎=Jessie & James; 莉莉艾的全力=Lillie's Full Force
抽取能量=Draw Energy; 抽出能量=Draw Energy; 超强药水=Great Potion; 伟大药水=Great Potion; 联手切换=Tag Switch; 肌力护膝=Buff Padding; 金属核心屏障=Metal Core Barrier
一树=Will; 小霞的愿望=Misty's Favor; 小霞的请求=Misty's Favor; 教练训练家=Coach Trainer; 马睿因=Molayne; 循环能量=Recycle Energy; 回收利用能量=Recycle Energy
裁判口哨=Judge Whistle; 超强捕捉器=Great Catcher; 伟大捕捉器=Great Catcher; 诸岛巡礼之证=Island Challenge Amulet; 大木博士的安排=Professor Oak's Setup; 大木博士的准备=Professor Oak's Setup
小霞&科拿=Misty & Lorelei; 祈祷师=Channeler; 无人发电厂=Power Plant; 弱点防守能量=Weakness Guard Energy; 打空保险=Blunder Policy; 亚玄=Riley; 玄=Riley; 文柚果=Sitrus Berry
幸运蛋=Lucky Egg; 手机洛托姆=Rotom Phone; 燃烧围巾=Burning Scarf; 木子果=Lum Berry; 奇异罐头=Suspicious Food Tin; 伽勒尔矿山=Galar Mine; 英雄奖牌=Hero's Medal; 茂诗=Cara Liss
索德与西尔迪=Sordward & Shielbert; 一击卷轴 愤怒之卷=Single Strike Scroll of Scorn; 一击卷轴 贯通之卷=Single Strike Scroll of Piercing; 一击卷轴 牙龙之卷=Single Strike Scroll of the Fanged Dragon
连击卷轴 漩涡之卷=Rapid Strike Scroll of Swirls; 连击卷轴 滔天之卷=Rapid Strike Scroll of the Skies; 连击卷轴 飞龙之卷=Rapid Strike Scroll of the Flying Dragon
生存套装=Expedition Uniform; 宝可梦小朋友=Poké Kid; 伽勒尔胸甲=Galarian Chestplate; 滑板手的公园=Skaters' Park; 机器鹕=Cram-o-matic; 清除古龙水=Canceling Cologne
乐园度假地=Paradise Resort; 幻象之门=Mirage Gate; 工具箱=Tool Box; 送货无人机=Delivery Drone; 奈奈美的协助=Daisy's Help; 加油牛奶=Fighting Au Lait
招式学习器 临危一击=Technical Machine: Crisis Punch; 重力山=Gravity Mountain; 妨碍书信=Meddling Memo; 公民馆=Community Center; 遗赠能量=Legacy Energy
胜利之证=Victory Proof; 胜利之印=Victory Symbol; 胜利之证(冠军)=Victory Symbol; 胜利之证(亚军)=Victory Symbol; 胜利之证(季军)=Victory Symbol; 玳萝=Lida
支援按铃=Call Bell; 推理套装=Deduction Kit; 古老的背盖化石=Antique Cover Fossil; 尖钉能量=Spiky Energy; 胜利勋章=Victory Medal; 退货标签=Return Label; 娜姿&哈奇库=Sabrina & Brycen
丽枣&哈奇酷侠=Bellelba & Brycen-Man; 能量搬运=Eneporter; 危险钻头=Dangerous Drill; 窥视红牌=Peeking Red Card; 帅哥口哨=Looker Whistle; 友友球=Friend Ball; 混合药草=Mixed Herbs; 混和药草=Mixed Herbs
彩虹笔刷=Rainbow Brush; 夏伯的孤注一掷=Blaine's Last Stand; 夏伯的一决胜负=Blaine's Last Stand; 骷髅队手下=Team Skull Grunt; 垂钓者=Fisherman; 钓鱼者=Fisherman; 成也・大木=Samson Oak; 哈拉=Hala
帅哥=Looker; 登山男=Hiker; 维拉火山公园=Wela Volcano Park; 虚无之海=Sea of Nothingness; 拉纳基拉山=Mount Lanakila; 清水存储碟=Water Memory; 清水记忆碟=Water Memory
战斗存储碟=Fighting Memory; 战斗记忆碟=Fighting Memory; 火焰存储碟=Fire Memory; 火焰记忆碟=Fire Memory; 电子记忆碟=Electric Memory; 青草记忆碟=Grass Memory
妖精坠饰【草】=Fairy Charm Grass; 妖精坠饰【超】=Fairy Charm Psychic; 妖精坠饰【龙】=Fairy Charm Dragon; 妖精坠饰【斗】=Fairy Charm Fighting; 妖精坠饰【雷】=Fairy Charm Lightning; 妖精坠饰 【雷】=Fairy Charm Lightning
妖精坠饰 究极异兽=Fairy Charm UB; 妖精坠饰 UB=Fairy Charm UB; 妖精坠饰 特性=Fairy Charm Ability; 赤日◇=Cyrus ◇; 超提升能量◇=Super Boost Energy ◇; 超提升能量◇=Super Boost Energy ◇
记忆能量=Memory Energy; 特制捕捉器=Custom Catcher; 放逐搅拌器=Lost Blender; 龙之钩爪=Dragon Talon; 究极空间=Ultra Space; 雷霆山◇=Thunder Mountain ◇; 黑市◇=Black Market ◇
生命之森◇=Life Forest ◇; 瞬移能量=Warp Energy; 究极球=Beast Ball; 金属护目镜=Metal Goggles; 扎奥博=Faba; 露莎米奈◇=Lusamine ◇; 火力工厂◇=Heat Factory ◇
弗拉达利研究所=Lysandre Labs; 弗拉达利实验室=Lysandre Labs; 异兽能量◇=Beast Energy ◇; 弗拉达利◇=Lysandre ◇; 阿渡◇=Lance ◇; 渡◇=Lance ◇; 天冠山=Mt. Coronet; 奇迹迷宫◇=Wondrous Labyrinth ◇
虹色之花=Rainbow Flower; 飞行Z 空气之刃=Flyinium Z: Air Slash; 飞行Z 空气斩=Flyinium Z: Air Slash; 夏伯的猜谜秀=Blaine's Quiz Show; 正辉的解析=Bill's Analysis; 微寐森林=Slumbering Forest
竞技场导航=Stadium Nav; 惊吓箱=Surprise Box; 一般Z 撞击=Normalium Z: Tackle; 异兽法宝=Beast Bringer; 异兽秘石=Beastite; 紫苑镇=Lavender Town; 宝可梦研究所=Pokémon Research Lab
龙Z 龙爪=Dragonium Z: Dragon Claw; 究极森林的神纸使=Ultra Forest Kartenvoy; 马志士的作战策略=Lt. Surge's Strategy; 马志士的作战=Lt. Surge's Strategy; 莉佳=Erika
小霞的干劲=Misty's Determination; 小霞的御水技=Misty's Water Command; 小刚的训练=Brock's Training; 小霞的华蓝市道馆=Misty's Cerulean City Gym; 小刚的深灰市道馆=Brock's Pewter City Gym
退化喷雾Z=Devolution Spray Z; 耳鸣铃铛=Ear-Ringing Bell; 混沌潮漩=Chaotic Swell; 混沌之潮漩=Chaotic Swell; 垃圾岛=Dust Island; 暴雪镇=Blizzard Town; 辣味香料咖喱=Spicy Seasoned Curry
蜜叶=Honey; 拉苯博士=Professor Laventon; 挖洞兄弟=Digging Duo; 咒术之铲=Cursed Shovel; 金珠=Nugget; 万灵药=Full Heal; 邓培=Dan; 相仿铃铛=Familiar Bell; 惊悚【超】能量=Horror Psychic Energy
加油Y喇叭=Yell Horn; 逆境手套=Struggle Gloves; 滚滚浓烟=Billowing Smoke; 呐喊队的助威毛巾=Team Yell Towel; 尖钉镇=Spikemuth; 阿罗拉的伙伴=Friends in Alola; 电气充电器=Electrocharger
玩家庆典=Players Ceremony; 呐喊队的应援=Team Yell's Cheer; 美味之水套装=Fresh Water Set; 滋养能量=Regenerative Energy; 应急果冻=Emergency Jelly; 古老的贝壳化石=Antique Helix Fossil
古老的甲壳化石=Antique Dome Fossil; 古老的秘密琥珀=Antique Old Amber; 练习室=Practice Studio; 巡逻帽=Patrol Cap; 招式学习器机=TM Machine; 订购箱=Boxed Order; ‌订购箱=Boxed Order; 订购平板=Order Pad
手持修剪器=Hand Trimmer; 大师球=Master Ball; 重启舱=Reboot Pod; 豪华炸弹=Deluxe Bomb; 毅万与馥好=Billy & O'Nare; 紧急切换=Scramble Switch; 悠闲尾草=Chill Teaser Toy; 完美搅拌器=Perfect Mixer
古老的根状化石=Antique Root Fossil; 陈旧的根状化石=Antique Root Fossil; 贵重推车=Precious Trolley; 奇迹耳机=Miracle Headset; 伟大巨树=Grand Tree; 振奋竞技场=Lively Stadium; 寻宝装置=Treasure Tracker
洛拍棒=Roto-Stick; 石之洞窟=Granite Cave; 尖钉镇道馆=Spikemuth Gym; 莉莉艾的决心=Lillie's Determination; 火箭队的催眠装置=Team Rocket's Hypnotizer
博士的研究（红豆杉博士）=Professor's Research (Professor Juniper); 博士的研究（维罗博士）=Professor's Research (Professor Willow)
古老的羽毛化石=Antique Plume Fossil; 陈旧的羽毛化石=Antique Plume Fossil; 陈旧的颚之化石=Antique Jaw Fossil; 陈旧的鳍之化石=Antique Sail Fossil; 陈旧的头盖化石=Antique Skull Fossil; 陈旧的盾甲化石=Antique Armor Fossil
英勇手镯=Brave Bangle; 点火能量=Ignition Energy; 扭曲能量=Warp Energy; 古代水晶=Ancient Crystal; 化石发掘地图=Fossil Excavation Map; 究极调查队=Ultra Recon Squad; 以太基金会职员=Aether Foundation Employee
开洞之铲=Hole-Digging Shovel; 破旧电脑=Old PC; 逆境保险=Adversity Policy; 空手道王的修炼=Black Belt's Training; 名侦探皮卡丘=Detective Pikachu; 邪恶仙子伊布V=Dark Sylveon V; 阿渡的喷火龙V=Lance's Charizard V
超级勾魂眼&班基拉斯GX=Mega Sableye & Tyranitar-GX; 木木枭&阿罗拉 椰蛋树GX=Rowlet & Alolan Exeggutor-GX; 臭臭泥&阿罗拉 臭臭泥GX=Muk & Alolan Muk-GX; 雷丘&阿罗拉 雷丘GX=Raichu & Alolan Raichu-GX
超级长耳兔&胖丁GX=Mega Lopunny & Jigglypuff-GX; 结冰洛托姆=Frost Rotom; 帕路奇亚LV.X=Palkia LV.X; 船长 皮卡丘=Captain Pikachu
完全体搅拌器=Perfect Mixer; 辣味香料咖哩=Spicy Seasoned Curry; 诅咒之铲=Cursed Shovel; 加油Y型喇叭=Yell Horn; 和平公园=Peaceful Park; 平和公园=Peaceful Park; 冠军庆典=Champions Festival; 台北的皮卡丘=Taipei's Pikachu
`);

/** Тайваньские имена, у которых в КНР то же имя у другой карты, и имена карт, которых официальный сайт не показывает. */
export const TAIWANESE: Array<[string, string]> = parse('勝利之證=Victory Symbol; 春紫=Lebanne; 茂詩=Cara Liss; 索德與西爾迪=Sordward & Shielbert');

/**
 * Индонезийские и тайские карты, у которых нет пары на другом языке: сборные сеты, Sun & Moon, промо. Каждое имя сверено с
 * японскими и английскими картами по виду и художнику, а где художник тот же у многих — по тексту карты.
 */
export const INDONESIAN: Array<[string, string]> = parse(`
Sekop Terkutuk=Cursed Shovel; Surat Pemotivasi=Letter of Encouragement; Topi Patroli=Patrol Cap; Pukulan Balas Dendam=Vengeful Punch; MJ Energy Turbo=Technical Machine: Turbo Energize
MJ Serangan Mendadak=Technical Machine: Blindside; Dafin=Larry; Muna=Rika; Gadis Parasol=Parasol Lady; Poppy=Poppy; Saura=Ryme; Boneka Snorlax=Snorlax Doll; Kemoceng Terkutuk=Cursed Duster
Rompi Tidak Mau Kalah=Defiance Vest; Norman=Norman; Roark=Roark; Tulip=Tulip; Kotak Pesan Dulu=Boxed Order; Drum Kebangkitan=Awakening Drum; Hand Trimmer=Hand Trimmer; Reboot Pod=Reboot Pod
Hero Mantle=Hero's Cape; Baton Berat=Heavy Baton; Salvio=Salvatore; Rimba Berbahaya=Perilous Jungle; Laboratorium Logam=Full Metal Lab; Energi Teratas Neo=Neo Upper Energy; Unfair Stamp=Unfair Stamp
Seruling Musik Tradisional=Accompanying Flute; Kotak Rahasia=Secret Box; Aroma Hiper=Hyper Aroma; Bola Love=Love Ball; Penyokong Bertahan Hidup=Survival Brace; Handy Circulator=Handheld Fan
Helm Keberuntungan=Lucky Helmet; Pengurus=Caretaker; Lucian=Lucian; Gravel=Perrin; Haskev=Hassel; Balai Kota=Community Center; Energi Bumerang=Boomerang Energy; Sinar Berbahaya=Dangerous Laser
Fosil Akar Usang=Antique Root Fossil; Fosil Penutup Usang=Antique Cover Fossil; Poké Vital A=Poké Vital A; Beri Payapa=Payapa Berry; Beri Occa=Occa Berry; Manik Gravitasi=Gravity Gemstone
Jam Pasir Kekuatan=Powerglass; Deluxe Bomb=Deluxe Bomb; Cassiopeia=Cassiopeia; Konspirasi Xerosic=Xerosic's Machinations; Algo=Kofu; Pohon Besar Agung=Grand Tree; Akademi Saat Malam=Academy at Night
Transfer Energi PRO=Energy Search Pro; Bel Penyelamat=Call Bell; Set Deduksi=Deduction Kit; Scramble Switch=Scramble Switch; Bola Dusk=Dusk Ball; Mainan Santai=Chill Teaser Toy; Surat Penghambat=Meddling Memo
Miracle Intercom=Miracle Headset; Megaton Blower=Megaton Blower; Obat Rahasia Naga=Dragon Elixir; Beri Passho=Passho Berry; Counter Gain=Counter Gain; Amulet Harapan=Amulet of Hope; Beri Colbur=Colbur Berry
Beri Babiri=Babiri Berry; MJ Fluorite=Technical Machine: Fluorite; Peselancar=Surfer; Cyano=Cyrano; Kecerdikan Clemont=Clemont's Quick Wit; Drasna=Drasna; Tatapan Jasmine=Jasmine's Gaze
Daya Tarik Lisia=Lisia's Appeal; Stadium Gempar=Lively Stadium; Gunung Gravitasi=Gravity Mountain; Energi Kaya=Enriching Energy; Obat Luka Super=Super Potion; PP Up N=N's PP Up; Tiket Penggantian=Redeemable Ticket
Tas Hop=Hop's Bag; Ikat Kepala Pilihan Hop=Hop's Choice Band; Mutiara Lillie=Lillie's Pearl; Semangat Tarung Iris=Iris's Fighting Spirit; MC Pemeriah Acara=Emcee's Hype; Jejaka Garang=Ruffian
Perekrutan Brock=Brock's Scouting; Gua Granit=Granite Cave; Istana N=N's Castle; Gym Kota Spikemuth=Spikemuth Gym; Kota Fermentasi=Levincia; Kota Postwick=Postwick; Energi Duri=Spiky Energy
Tandu Pertolongan=Rescue Stretcher; Dex Rotom=Rotom Dex; Asuransi Kelemahan=Weakness Policy; Baton Harapan=Wishful Baton; Malo=Mallow; Bukit Brooklet=Brooklet Hill
Gunung Lanakila=Mount Lanakila; Energi Bening Ganda=Double Colorless Energy; Lotre Energi=Energy Loto; Pemindah Kerusakan=Damage Mover; Dumbbell Binaraga=Bodybuilding Dumbbells
Profesor Kukui=Professor Kukui; Anak Buah Tim Tengkorak=Team Skull Grunt; Lilie=Lillie; Altar Rembulan=Altar of the Moone; Altar Mentari=Altar of the Sunne; Kota Po=Po Town
Energi Pelangi=Rainbow Energy; Pelampung Penyelamat=Switch Raft; Energi Spinner=Energy Spinner; Peta Menggali Fosil=Fossil Excavation Map; Fosil Misterius=Unidentified Fossil
Batu Api=Fiery Flint; Bola Lure=Lure Ball; Petugas Aether Foundation=Aether Foundation Employee; Wanita=Lady; Turis=Sightseer; Weik=Crasher Wake; Taman Gunung Berapi Wela=Wela Volcano Park
Super Boost Energi ◇=Super Boost Energy ◇; Unite Energy {Petarung} {Kegelapan} {Peri}=Unit Energy FightingDarknessFairy
Unite Energy {Listrik} {Psychic} {Logam}=Unit Energy LightningPsychicMetal; Energi Unite {G}{F}{W}=Unit Energy GrassFireWater; Palu Susulan=Wait and See Hammer
Electric Charge=Electrocharger; Electric Power=Electropower; Mix Herb=Mixed Herbs; Penggorengan Baja=Metal Frying Pan; Metal Goggle=Metal Goggles; Pelajaran Prof. Elm=Professor Elm's Lecture
Pasukan Ultra Recon=Ultra Recon Squad; Lens◇=Lance ◇; Kuil Penghukuman=Shrine of Punishment; Gunung Koronet=Mt. Coronet; Wonder Labyrinth ◇=Wondrous Labyrinth ◇
Mesin Daur Ulang Energi=Energy Recycle System; Mesin Belanja=Order Pad; Bola Net=Net Ball; Helmet Pilihan=Choice Helmet; Kartu Mantra=Spell Tag; Kuku Naga=Dragon Talon
Penyelidik Bawah Tanah=Underground Expedition; Nelayan=Fisherman; Reporter TV=TV Reporter; Zinia=Zinnia; Klub Fan Pokémon=Pokémon Fan Club; Reparasi Bill=Bill's Maintenance; Morti=Morty
Gunung Petir◇=Thunder Mountain ◇; Tiang Langit=Sky Pillar; Bola Besar=Great Ball; Pengangkat Pokémon Super=Super Scoop Up; Bola Timer=Timer Ball; Kartu Merah Pengintai=Peeking Red Card
Pengalih Multi=Multi Switch; Penyembuh Maksimum=Max Potion; Obat Luka Maksimum=Max Potion; Rotom Dex Mode Poké Finder=Rotom Dex Poké Finder Mode; Memori Listrik=Electric Memory
Memori Psikis=Psychic Memory; Memori Tanding=Fighting Memory; Memori Api=Fire Memory; Aserola=Acerola; Wikke=Wicke; Sofokles=Sophocles
Daerah Perlindungan Aether Paradise=Aether Paradise Conservation Area; Hutan Yang Terlahap=Devoured Field; Semprotan Penuduh=Tormenting Spray; Energy Recicle=Energy Recycler
Malasada Besar=Big Malasada; Bola Sarang=Nest Ball; Kristal Purba=Ancient Crystal; Ikat Kepala Pilihan=Choice Band; Dash Pouch=Dashing Pouch; Duri Beracun=Poison Barb
Breeder Pokémon=Pokémon Breeder; Pendaki Gunung=Hiker; Laut Kehampaan=Sea of Nothingness; Sepeda Akro=Acro Bike; Herbal Pembangkit=Life Herb; Bola Friend=Friend Ball
Tas Petualang=Adventure Bag; Fairy Charm {G}=Fairy Charm Grass; Fairy Charm {P}=Fairy Charm Psychic; Fairy Charm {F}=Fairy Charm Fighting; Fairy Charm {N}=Fairy Charm Dragon
Fairy Charm {L}=Fairy Charm Lightning; Sairus◇=Cyrus ◇; Pertandingan Blain=Blaine's Last Stand; Keputusan Steven=Steven's Resolve; Teit & Lisa=Tate & Liza; Lysandra◇=Lysandre ◇
Pembuat Apricorn=Apricorn Maker; Peniru=Copycat; Pabrik Membara◇=Heat Factory ◇; Lab Lysandra=Lysandre Labs; Energi Memori=Memory Energy; Pelatih Gym=Gym Trainer
Penelitian Profesor (Profesor Willow)=Professor's Research (Professor Willow); Profesor Burnet=Professor Burnet; Harga Diri Marnie=Marnie's Pride; Asuransi Memeleset=Blunder Policy
Kari Rempah Pedas=Spicy Seasoned Curry; Crosseiver=Crossceiver; Energi Bentuk Fusion=Fusion Strike Energy; Koki=Cook; Bocah Penangkap Serangga=Bug Catcher; Tanda Kemenangan=Victory Symbol; Pikachu Pokémon RUN=Pokémon RUN Pikachu; Terapagos dan Teman-teman=Terapagos & Friends; Kereta Penukar=Switch Cart
Bola Feather=Feather Ball; Profesor Laventon=Professor Laventon; Kuil Sinnoh=Temple of Sinnoh; Penggali Bersaudara=Digging Duo; Nona=Lady; Energi Hadiah=Gift Energy
Taman Ketenangan=Peaceful Park; Energi Regenerasi=Regenerative Energy; Fanfare Perayaan=Celebratory Fanfare; Tongkat Pancing Lana=Lana's Fishing Rod
Radar Elektromagnetik=Electromagnetic Radar; Kotak Kejutan=Surprise Box; Bola Cherish=Cherish Ball; Boneka Pokémon Lilie=Lillie's Poké Doll; Tudung Penyusup=Stealthy Hood
Bunga Warna Pelangi=Rainbow Flower; Flyinium Z: Sayatan Udara=Flyinium Z: Air Slash; William=Will; Kartenvoi Hutan Ultra=Ultra Forest Kartenvoy; Pertunjukan Kuis Blain=Blaine's Quiz Show
Jebakan Koga=Koga's Trap; Pengasingan Giovanni=Giovanni's Exile; Saran Sabrina=Sabrina's Suggestion; Eksplorasi Green=Green's Exploration; Roksi=Roxie; Molein=Molayne
Malo & Lana=Mallow & Lana; Strategi Letnan Serj=Lt. Surge's Strategy; Gelombang Kekacauan=Chaotic Swell; Kota Lavender=Lavender Town; Pulau Dust=Dust Island; Hutan Viridian=Viridian Forest
Kota Blizzard=Blizzard Town; Hutan Tidur=Slumbering Forest; Energi Pengambil Kartu=Draw Energy; Energi Daur Ulang=Recycle Energy; Navigator Stadium=Stadium Nav; Kristal Api=Fire Crystal
Sabuk Hitam=Karate Belt; Jimat Tantangan Pulau=Island Challenge Amulet; Dragonium Z: Cakar Naga=Dragonium Z: Dragon Claw; Normalium Z: Serudukan=Normalium Z: Tackle
Lonceng Pengguncang Telinga=Ear-Ringing Bell; Penyelesaian N=N's Resolve; Susunan Prof. Oak=Professor Oak's Setup; Maniak Pokémon=Poké Maniac; Permintaan Misty=Misty's Favor
Teknik Air Misty=Misty's Water Command; Tekad Misty=Misty's Determination; Dukun=Channeler; Taktik Blue=Blue's Tactics; Keberanian Brock=Brock's Grit; Pelatihan Brock=Brock's Training
Mei=Rosa; Tukang Las=Welder; Gym Kota Cerulean Misty=Misty's Cerulean City Gym; Perapian Raksasa=Giant Hearth; Gym Kota Pewter Brock=Brock's Pewter City Gym; Kota Kegelapan=Dark City
Laboratorium Pokémon=Pokémon Research Lab; Pembangkit Tenaga Listrik=Power Plant; Energi Pelindung Kelemahan=Weakness Guard Energy; Energi Akselerasi Lipat Tiga=Triple Acceleration Energy
Komunikator Pokémon=Pokémon Communication; Batu Kegelapan=Dusk Stone; Kebaikan Erika=Erika's Hospitality; Analisa Bill=Bill's Analysis; Kekuatan Penuh Lilie=Lillie's Full Force
Tantangan Red=Red's Challenge; Tempat Latihan Bela Diri=Martial Arts Dojo; Energi Dasar Peri=Fairy Energy; Madu Manis=Sweet Honey; Set Air Penyegar=Fresh Water Set
Tim Yell Penyemangat=Team Yell's Cheer; Pencinta Api Unggun=Kindler; Jeli Darurat=Emergency Jelly; Capture Aroma=Capturing Aroma; Pas VIP Pertarungan=Battle VIP Pass
Batu Segel Hutan=Forest Seal Stone; Sepatu Trekking=Trekking Shoes; Tongsis Rotom=Roto-Stick; Arder dan Milia=Billy & O'Nare; Bola Heavy Hisui=Hisuian Heavy Ball; Lost Sweeper=Lost Vacuum
Energi Turbo Ganda=Double Turbo Energy; Mesin MJ=TM Machine; Mesin Hipnotis Tim Roket=Team Rocket's Hypnotizer; Simbol Kemenangan=Victory Symbol; Roti Lapis Arvin=Arven's Sandwich
Robot Pengganggu Tim Roket=Team Rocket's Bother-Bot; Bola Great Tim Roket=Team Rocket's Great Ball; Bom Kejutan Tim Roket=Team Rocket's Venture Bomb; Fosil Bulu Usang=Antique Plume Fossil
Sekop Pelubang=Hole-Digging Shovel; Asuransi Kemalangan=Adversity Policy; Motivasi Rosa=Rosa's Encouragement; Gris=Grisham; Deura=Lida; Lentera Petualangan=Adventure Lantern
Topi Mega Rayquaza=Mega Rayquaza Cap; Keseriusan Korrina=Korrina's Determination; Fight Arena=Fighting Arena; Es Krim Jumbo=Jumbo Ice Cream; Heat Burner=Blowtorch; Jimat Suci=Sacred Charm
Lembah Vertigo=Dizzying Valley; Urbain=Urbain; Pemukul Energi=Energy Swatter; Fosil Rahang Usang=Antique Jaw Fossil; Fosil Sirip Usang=Antique Sail Fossil; Memori Inti=Core Memory
Pelayan=Waitress; Taragon=Tarragon; Lilac=Jacinthe; Kota Lumiose=Lumiose City; Energi {Daun} Tumbuh=Growing Grass Energy; Energi {Petarung} Bebatuan=Rocky Fighting Energy
Bel Kegelapan=Dark Bell; Jaring Panen Ikan=Great Haul Net; Fosil Tengkorak Usang=Antique Skull Fossil; Fosil Perisai Usang=Antique Armor Fossil; Buku Perubahan Wujud=Transformation Tome
Lencana Ulang=Backtrack Badge; Energi {Api} Nitro=Nitro Fire Energy; Energi {Air} Gelembung=Bubbly Water Energy; Energi {Listrik} Voltase=Voltaic Lightning Energy
Energi {Kegelapan} Bayangan=Shadowy Darkness Energy; Energi {Logam} Magnet=Magnetic Metal Energy; Nasi Kepal Lezat=Tasty Rice Ball; Selempang Ikatan=Bonding Sash
Rompi Pesanan Khusus=Custom Vest; Kepercayaan Zinnia=Zinnia's Trust; Penataran Tate & Liza=Tate & Liza's Training; Semangat Membara Wake=Crasher Wake's Passion
Palung Laut Legendaris=Legendary Trench; Puncak Gunung Legendaris=Legendary Summit; Gua Lava Legendaris=Legendary Pyroduct
Blasefalon GX=Blacephalon GX; Elektroda GX=Electrode GX; Raikou GX=Raikou GX; Thundurus GX=Thundurus GX; Tornadus GX=Tornadus GX
Royal Mask=The Masked Royal
`);
export const INDONESIAN_FRAMES: Array<[string, string]> = parse(`
| <Steven>=Steven's |; | <Marnie>=Marnie's |; | <N>=N's |; | <Hop>=Hop's |; | <Hop> ex=Hop's | ex; Hisuian |=Hisuian |; Galarian |=Galarian |; Alolan |=Alolan |; Paldean |=Paldean |
| <Dafin>=Larry's |; | <Dafin> ex=Larry's | ex; | Sayap Fajar GX=Dawn Wings | GX; | Surai Senja GX=Dusk Mane | GX; | Ultra GX=Ultra | GX; | Berkemeja Batik=Batik Shirt |
`);
export const THAI: Array<[string, string]> = parse(`
กระดิ่งลอกเลียนแบบ=Familiar Bell; โดรนโรตอม=Drone Rotom; คอมพิวเตอร์เก่าโทรม=Old PC; ฟอสซิลพิลึก=Rare Fossil; เหรียญผู้กล้า=Hero's Medal; ผ้าคลุมยอดทน=Cape of Toughness; ร่มกันแดดคันใหญ่=Big Parasol
เมมโมรี่แคปซูล=Memory Capsule; ควันพวยพุ่ง=Billowing Smoke; แดนดิ=Leon; บอลกาย=Ball Guy; ลีกสตาฟ=League Staff; บ่อน้ำร้อนกีร์กุส=Circhester Bath; ชูตสเตเดียม=Wyndon Stadium; เอนเนอร์จี้สโตน[ต่อสู้]=Stone Fighting Energy
ผ้าเชียร์ของแก๊งเยล=Team Yell Towel; ลำโพงเชียร์ Y=Yell Horn; โมโมชีส=Moomoo Cheese; ดาบขึ้นสนิม=Rusted Sword; โล่ขึ้นสนิม=Rusted Shield; กล้องส่องทางไกล=Telescopic Sight; โรส=Rose; สไปค์ทาวน์=Spikemuth
ป่าเรืองแสง=Glimwood Tangle; เอนเนอร์จี้ไฮด์ [ความมืด]=Hiding Darkness Energy; พลั่วคำสาป=Cursed Shovel
อุคัตซึ=Cara Liss; ยิมเทรนเนอร์=Gym Trainer; ซอร์ดกับชิลดี้=Sordward & Shielbert; มิตสึบะ=Honey; ชิโรนะ=Cynthia; อุ๊อุโรบอต=Cram-o-matic; ประกันภัยไม่ตรง=Blunder Policy
ศาสตราจารย์เบอร์เนต=Professor Burnet; งานวิจัยของศาสตราจารย์ (ศาสตราจารย์วิลโลว์)=Professor's Research (Professor Willow); แกงกะหรี่รสเผ็ดร้อน=Spicy Seasoned Curry; เก็น=Riley
ศาสตราจารย์ลาเวน=Professor Laventon; พี่น้องนักขุด=Digging Duo; ความทะนงตนของแมรี=Marnie's Pride; กาลาร์ บาลิโคโอรุV=Galarian Mr. Rime V; กาจิกุมะV=Ursaluna V
ลิซาร์ดอนV ของวาตารุ=Lance's Charizard V; นิมเฟียV ชั่วร้าย=Dark Sylveon V; อุทยานสงบใจ=Peaceful Park; โหมโรงฉลองชัย=Celebratory Fanfare; แชมเปี้ยนเฟสติวัล=Champions Festival
น้ำผึ้ง=Sweet Honey; ชุดน้ำดื่มสะอาด=Fresh Water Set; กองเชียร์ของแก๊งเยล=Team Yell's Cheer; แคมป์ไฟ=Kindler; เยลลี่ฉุกเฉิน=Emergency Jelly; ไม้เซลฟี่โรตอม=Roto-Stick
บิลเลียนกับแนร์=Billy & O'Nare; เครื่องผลิตแมชชีนท่า=TM Machine; อุปกรณ์สะกดจิตของแก๊งร็อกเกต=Team Rocket's Hypnotizer; พาราไดส์รีสอร์ต=Paradise Resort; เครื่องหมายแห่งชัยชนะ=Victory Symbol
แซนด์วิชของเปปเปอร์=Arven's Sandwich; โรบอตขัดจังหวะของแก๊งร็อกเกต=Team Rocket's Bother-Bot; ซูเปอร์บอลของแก๊งร็อกเกต=Team Rocket's Great Ball
ระเบิดตกใจของแก๊งร็อกเกต=Team Rocket's Venture Bomb; ฟอสซิลขนนกเก่าแก่=Antique Plume Fossil; พลั่วเจาะรู=Hole-Digging Shovel; บัตรประกันอุปสรรค=Adversity Policy; เจ็ต=Jett
กำลังใจจากเม=Rosa's Encouragement; เดอูโร=Lida; ตะเกียงแห่งการผจญภัย=Adventure Lantern; หมวกแก๊ปเมก้าเร็คควอซา=Mega Rayquaza Cap; ความตั้งใจจริงของคอร์นี=Korrina's Determination
ฮารูจิโอ=Lebanne; ไฟท์อารีนา=Fighting Arena; ไอศกรีมจัมโบ้=Jumbo Ice Cream; ฮีทเบิร์นเนอร์=Blowtorch; เครื่องรางศักดิ์สิทธิ์=Sacred Charm; หุบเขาตาลาย=Dizzying Valley; ไก=Urbain
โนโกก็อจจิex <ของอาโอกิ>=Larry's Dudunsparce ex; ที่ปัดพลังงาน=Energy Swatter; ฟอสซิลกรามเก่าแก่=Antique Jaw Fossil; ฟอสซิลครีบเก่าแก่=Antique Sail Fossil; คอร์เมมโมรี=Core Memory
พนักงานเสิร์ฟหญิง=Waitress; ทาร์รากอน=Tarragon; ยูคาริ=Jacinthe; มิอาเรซิตี้=Lumiose City; เอนเนอร์จี้โกรว์[หญ้า]=Growing Grass Energy; เอนเนอร์จี้ร็อก[ต่อสู้]=Rocky Fighting Energy
กระดิ่งความมืด=Dark Bell; ตาข่ายโกยเหยื่อ=Great Haul Net; ฟอสซิลกะโหลก <เก่าแก่>=Antique Skull Fossil; ฟอสซิลโล่ <เก่าแก่>=Antique Armor Fossil; ตำราเปลี่ยนร่าง=Transformation Tome
เหรียญตราลองใหม่=Backtrack Badge; เอนเนอร์จี้ไนโตร[ไฟ]=Nitro Fire Energy; เอนเนอร์จี้บับเบิล[น้ำ]=Bubbly Water Energy; เอนเนอร์จี้โวลต์[สายฟ้า]=Voltaic Lightning Energy
เอนเนอร์จี้ชาโดว์[ความมืด]=Shadowy Darkness Energy; เอนเนอร์จี้แมกเน็ท[โลหะ]=Magnetic Metal Energy; ข้าวปั้นแสนอร่อย=Tasty Rice Ball; สายสะพายแห่งสายสัมพันธ์=Bonding Sash
เสื้อเกราะสั่งทำพิเศษ=Custom Vest; ความเชื่อใจของฮิกานะ=Zinnia's Trust; การฝึกวิชาของฟูกับรัน=Tate & Liza's Training; ความมุ่งมั่นร้อนแรงของแม็กซ์=Crasher Wake's Passion
ร่องลึกก้นสมุทรในตำนาน=Legendary Trench; ยอดขุนเขาในตำนาน=Legendary Summit; ถ้ำลาวาในตำนาน=Legendary Pyroduct
ซุกะโด้ง=Blacephalon; เท็คคากูยะ=Celesteela; อคูจิคิง=Guzzlord; พินพูคุ=Happiny; คามิทซึรูกิ=Kartana; อาโกโยง=Naganadel; อุทซึรอยด์=Nihilego
เฟโรเช=Pheromosa; เบเวนอม=Poipole; สึนเดะสึนเดะ=Stakataka; โซนาโนะ=Wynaut; เด็นจูโมคุ=Xurkitree; อเซโรลา=Acerola; จักรยานวิบาก=Acro Bike
กระเป๋าพจญภัย=Adventure Bag; สตาร์ฟมูลนิธิอีเทอร์=Aether Foundation Employee; ศูนย์อนุรักษ์อีเทอร์พาราไดซ์=Aether Paradise Conservation Area
อโลลา นัชชี GX=Alolan Exeggutor GX; อโลลา โกโลเนีย GX=Alolan Golem GX; อโลลา เบ็ทเบเตอร์=Alolan Grimer; อโลลา การะการะ GX=Alolan Marowak GX
อโลลา เบ็ทเบเตอร์ GX=Alolan Muk GX; อโลลา เบ็ทเบตัน=Alolan Muk; อโลลา คิวคอน GX=Alolan Ninetales GX; อโลลา คิวคอน=Alolan Ninetales
อโลลา เปอร์เซียน GX=Alolan Persian GX; อโลลา เปอร์เซียน=Alolan Persian; อโลลา ไรชู=Alolan Raichu; อโลลา รัตตา GX=Alolan Raticate GX
อโลลา แซนด์=Alolan Sandshrew; อโลลา แซนด์แพน GX=Alolan Sandslash GX; อโลลา แซนด์แพน=Alolan Sandslash; อโลลา โรคอน=Alolan Vulpix
แท่นบูชาจันทรา=Altar of the Moone; แท่นบูชาสุริยัน=Altar of the Sunne; คริสตัลโบราณ=Ancient Crystal; ช่างทำบงงุริ=Apricorn Maker; อควาแพตช์=Aqua Patch
อาร์เซอุส◇=Arceus ◇; อัลตร้าบอล=Beast Ball; บีสต์ริงเกอร์=Beast Bringer; พลังงานบีสต์◇=Beast Energy ◇; บีสต์ริง=Beast Ring; บีสต์ไนท์=Beastite
มาลาซาดาใหญ่=Big Malasada; การวิเคราะห์ของมาซากิ=Bill's Analysis; การซ่อมบำรุงของมาซากิ=Bill's Maintenance; แบล็กคิวเรม=Black Kyurem
ตลาดมืด◇=Black Market ◇; การวัดใจของคัตสึระ=Blaine's Last Stand; ควิซโชว์ของคาสึระ=Blaine's Quiz Show; บลิซาร์ดทาวน์=Blizzard Town
กลยุทธ์ของกรีน=Blue's Tactics; ดัมเบลเพิ่มพลัง=Bodybuilding Dumbbells; ยูรีกา=Bonnie; ความมุ่งมั่นของทาเคชิ=Brock's Grit
ยิมเมืองนิบิของทาเคชิ=Brock's Pewter City Gym; การฝึกฝนของทาเคชิ=Brock's Training; เนินเขาสายธาร=Brooklet Hill; แผ่นเสริมเพิ่มพลัง=Buff Padding
เซเลบี◇=Celebi ◇; คนทรง=Channeler; เกลียวพายุแห่งความโกลาหล=Chaotic Swell; พรีเชียสบอล=Cherish Ball; ค้อนขุดแซ่ก=Chip-Chip Ice Axe
ผ้าคาดหัวแห่งความแน่วแน่=Choice Band; หมวกนิรภัยยึดมั่น=Choice Helmet; ยาคอน=Clay; โค้ชเทรนเนอร์=Coach Trainer; เคาน์เตอร์เอนเนอร์จี้=Counter Energy
แม็กซ์=Crasher Wake; คัสตอมแคชเชอร์=Custom Catcher; ชิโรนะ & คัทลียา=Cynthia & Caitlin; อาคากิ◇=Cyrus ◇; แดเมจมูฟเวอร์=Damage Mover; ลาฌูร์เน=Dana
สว่านมฤตยู=Dangerous Drill; ไนท์ซิตี้=Dark City; ดาร์กไร◇=Darkrai ◇; แดชพอช=Dashing Pouch; เนครอสมา ปีกแห่งรุ่งอรุณ GX=Dawn Wings Necrozma GX
เนครอสมา ปีกแห่งรุ่งอรุณ=Dawn Wings Necrozma; สเปรย์ย้อนวิวัฒนาการ Z=Devolution Spray Z; ทุ่งแล้งร้าง=Devoured Field; ดีแอนซี◇=Diancie ◇; คาร์เน=Diantha
เมตามอน◇=Ditto ◇; กรงเล็บมังกร=Dragon Talon; ดรากอน Z ดรากอนคลอว์=Dragonium Z: Dragon Claw; พลังงานดรอว์=Draw Energy
เนครอสมา แผงคอแห่งสนธยา GX=Dusk Mane Necrozma GX; เนครอสมา แผงคอแห่งสนธยา=Dusk Mane Necrozma; หินความมืด=Dusk Stone; ดัสต์ไอส์แลนด์=Dust Island
ระฆังก้องหู=Ear-Ringing Bell; เมมโมรีไฟฟ้า=Electric Memory; ทีชาร์จไฟฟ้า=Electrocharger; เรดาร์พลังแม่เหล็กไฟฟ้า=Electromagnetic Radar
พลังไฟฟ้า=Electropower; เครื่องย้ายพลังงาน=Eneporter; เครื่องหมุนเวียนพลังงาน=Energy Recycle System; ตัวหมุนพลังงาน=Energy Spinner
ความอารีย์ของเอริกะ=Erika's Hospitality; เอริกะ=Erika; สเก็ตบอร์ดหลบหนี=Escape Board; เลอซัวร์=Evelyn; เซาโบ=Faba
แฟรี่ชาร์มแห่งความสามารถ=Fairy Charm Ability; แฟรี่ชาร์ม「มังกร」=Fairy Charm Dragon; แฟรี่ชาร์ม「ต่อสู้」=Fairy Charm Fighting
แฟรี่ชาร์ม「หญ้า」=Fairy Charm Grass; แฟรี่ชาร์ม「สายฟ้า」=Fairy Charm Lightning; แฟรี่ชาร์ม「พลังจิต」=Fairy Charm Psychic
แฟรี่ชาร์ม UB「อัลตราบีสต์」=Fairy Charm UB; ฟิลด์โบลเวอร์=Field Blower; หินไฟ=Fiery Flint; เมมโมรีต่อสู้=Fighting Memory; ผลึกแห่งไฟ=Fire Crystal
เมมโมรีไฟ=Fire Memory; นักตกปลา=Fisherman; บิน Z แอร์สแลช=Flyinium Z: Air Slash; แผนที่ขุดหาฟอสซิล=Fossil Excavation Map; เฟรนด์บอล=Friend Ball
ฟรอสต์โรตอม=Frost Rotom; นาทาเนะ=Gardenia; ไจแอนท์บอมบ์=Giant Bomb; เตาอิฐขนาดยักษ์=Giant Hearth; การขับไล่ของซากากิ=Giovanni's Exile
กิราตินา◇=Giratina ◇; กลาดิโอ=Gladion; เกรทแคชเชอร์=Great Catcher; เกรทโพชั่น=Great Potion; การสำรวจของบลู=Green's Exploration; กีมะ=Grimsley
กุซมา & ฮาลา=Guzma & Hala; กุซมา=Guzma; ฮาลา=Hala; ฮาปู=Hapu; เฮา=Hau; ฮีทแฟคทอรี◇=Heat Factory ◇; นักปีนเขา=Hiker; เข็มขัดรัดตรึง=Hustle Belt
โนโบริกับคูดาริ=Ingo & Emmet; สัญลักษณ์การตระเวนเกาะ=Island Challenge Amulet; อันสุ=Janine; มิคัง=Jasmine; มุซาชิกับโคจิโร่=Jessie & James
จิราชิ◇=Jirachi ◇; นกหวีดของผู้ตัดสิน=Judge Whistle; คะฮิริ=Kahili; สายดำ=Karate Belt; คาคิ=Kiawe; กับดักของเคียว=Koga's Trap
คันเบ็ดของซุยเรน=Lana's Fishing Rod; ซุยเรน=Lana; วาตารุ◇=Lance ◇; ยาเพิ่มพลังเฮือกสุดท้าย=Last Chance Potion; ลาทิอาส◇=Latias ◇; ลาทิโอส◇=Latios ◇
เมืองชิอง=Lavender Town; ไลฟฟอเรสต์◇=Life Forest ◇; หญ้าคืนชีพ=Life Herb; ลิเลียสู้สุดใจ=Lillie's Full Force; ตุ๊กตาปิปปีของลิเลีย=Lillie's Poké Doll
ลิเลีย=Lillie; ลูเทีย=Lisia; นกหวีดของแฮนซัม=Looker Whistle; แฮนซัม=Looker; ลอสต์มิกเซอร์=Lost Blender; แผนสู้ของแมททิส=Lt. Surge's Strategy
ลูนาอาลา◇=Lunala ◇; ลัวร์บอล=Lure Ball; ลูซามีเนะ◇=Lusamine ◇; ลูซามีเนะ=Lusamine; ห้องวิจัยเฟลอร์เดอลี=Lysandre Labs; เฟลอร์เดอลี◇=Lysandre ◇
มาโอะ & ซุยเรน=Mallow & Lana; มาโอะ=Mallow; มาร์ส=Mars; สำนักต่อสู้=Martial Arts Dojo; ยาฟื้นพลังกายเต็มถัง=Max Potion
เมก้ามิมิล็อป & พูริน GX=Mega Lopunny & Jigglypuff GX; เมก้ายามิรามิ & บันกิราส GX=Mega Sableye & Tyranitar GX; เมมโมรีเอเนอร์จี้=Memory Energy
เมทัลคอร์บาเรีย=Metal Core Barrier; กระทะเหล็ก=Metal Frying Pan; แว่นครอบตาโลหะ=Metal Goggles; มัทซึริกะ=Mina; มิสซิ่งโคลเวอร์=Missing Clover
คาซุมิ & คันนะ=Misty & Lorelei; ยิมเมืองฮานาดะของคาซุมิ=Misty's Cerulean City Gym; ความแน่วแน่ของคาซึมิ=Misty's Determination
คำขอร้องของคาซุมิ=Misty's Favor; การจัดการน้ำของคาซุมิ=Misty's Water Command; สมุนไพรผสม=Mixed Herbs; มาเลย์น=Molayne; นมโมโม=Moomoo Milk
เลอมาแต็ง=Morgan; มัตสึบะ=Morty; ภูเขาลานาคิลา=Mount Lanakila; ภูเขาเท็นกัง=Mt. Coronet; เบ็ทเบตัน & อโลลา เบ็ทเบตัน GX=Muk & Alolan Muk GX
สับเปลี่ยนมัลติ=Multi Switch; มิสเทรี่เทรเชอร์=Mysterious Treasure; การเตรียมใจของ N=N's Resolve; คุจินาชิ=Nanu; เน็ตบอล=Net Ball; ลานุย=Nita
ปกติ Z พุ่งเข้าชน=Normalium Z: Tackle; ไรจิ=Olivia; แท็บเล็ตสั่งของ=Order Pad; การ์ดแดงแอบมอง=Peeking Red Card; พลูเมริ=Plumeria; เมืองโพ=Po Town
เงี่ยนพิษ=Poison Barb; ผู้คลั่งไคล้สัตว์ประหลาด=Poké Maniac; โปเกมอน เนวิเกเตอร์=PokéNav; คนเลี้ยงโปเกมอน=Pokémon Breeder
การสื่อสารของโปเกมอน=Pokémon Communication; ชมรมคนรักโปเกมอน=Pokémon Fan Club; สถาบันวิจัยโปเกมอน=Pokémon Research Lab; โรงปั่นไฟไร้คน=Power Plant
เลคเชอร์ของดร.อุสึกิ=Professor Elm's Lecture; การจัดเตรียมของดร.โอคิโดะ=Professor Oak's Setup; เมมโมรีพลังจิต=Psychic Memory
ไรชู & อโลลา ไรชู GX=Raichu & Alolan Raichu GX; เรนโบว์บรัช=Rainbow Brush; พลังงานสีรุ้ง=Rainbow Energy; ดอกไม้สีรุ้ง=Rainbow Flower
พลังงานรีไซเคิล=Recycle Energy; เรด & กรีน=Red & Blue; การท้าทายของเรด=Red's Challenge; เปลช่วยชีวิต=Rescue Stretcher; ฉลากส่งคืน=Return Label
โรลเลอร์สเกตเตอร์=Roller Skater; เม=Rosa; โปเกเด็กซ์โรตอม โหมดโปเกไฟน์เดอร์=Rotom Dex Poké Finder Mode; โปเกเด็กซ์โรตอม=Rotom Dex
โมคุโร & อโลลา นัชชี GX=Rowlet & Alolan Exeggutor GX; โฮมิกะ=Roxie; จุจุเบ & ฮาชิคุมัน=Bellelba & Brycen-Man; อิลิมะ=Ilima; ดอกเตอร์คุคุย=Professor Kukui;
ดับเบิลพลังงานไร้สี=Double Colorless Energy; พลังงานพื้นฐาน[แฟรี่]=Fairy Energy; เด็กหนุ่มจับแมลง=Bug Catcher; กรี=Grisham; การบอกใบ้ของนัตสึเมะ=Sabrina's Suggestion
นาริยะ โอคิโดะ=Samson Oak; ท้องทะเลเวิ้งว้าง=Sea of Nothingness; เชมิน◇=Shaymin ◇; ไชนิงอาร์เซอุส=Shining Arceus; ไชนิงเกโนเซ็กท์=Shining Genesect
ไชนิงโฮโอ=Shining Ho-Oh; ไชนิงจิราชิ=Shining Jirachi; ไชนิงลูเกีย=Shining Lugia; ไชนิงมิว=Shining Mew; ไชนิงเร็คควอซา=Shining Rayquaza
ไชนิงโวลเคเนียน=Shining Volcanion; ศาลเจ้าแห่งการสั่งสอน=Shrine of Punishment; นักท่องเที่ยว=Sightseer; เสาแห่งนภา=Sky Pillar
ป่าชวนเคลิ้ม=Slumbering Forest; โซลกาเลโอ◇=Solgaleo ◇; มามาเนะ=Sophocles; ยันต์คำสาป=Spell Tag; สเตเดียมเนวิเกเตอร์=Stadium Nav
หมวกซ่อนเร้น=Stealthy Hood; การตัดสินใจของไดโกะ=Steven's Resolve; ซุปเปอร์บูสท์เอนเนอร์จี◇=Super Boost Energy ◇
เครื่องเก็บคืนซูเปอร์โปเกมอน=Super Scoop Up; กล่องตกใจ=Surprise Box; ห่วงยางสลับตัว=Switch Raft; ผู้สื่อข่าวTV=TV Reporter; แท็กคอล=Tag Call
สับเปลี่ยนแท็ก=Tag Switch; คาปู โคเคโค◇=Tapu Koko ◇; ฟูกับรัน=Tate & Liza; ลูกสมุนแก๊งสกัล=Team Skull Grunt; ธันเดอร์เมาน์เทน◇=Thunder Mountain ◇
สเปรย์ตอกย้ำซ้ำเติม=Tormenting Spray; เอนเนอร์จี้เร่งสามเท่า=Triple Acceleration Energy; ยูเทิร์นบอร์ด=U-Turn Board
เทพกระดาษแห่งป่าอัลตรา=Ultra Forest Kartenvoy; อัลตร้าเนครอสมา GX=Ultra Necrozma GX; อัลตร้าเนครอสมา=Ultra Necrozma; หน่วยสำรวจอัลตร้า=Ultra Recon Squad
อัลตราสเปซ=Ultra Space; หน่วยสำรวจใต้พิภพ=Underground Expedition; ยูนิตพลังงาน「ต่อสู้ ความมืด แฟรี่」=Unit Energy FightingDarknessFairy
ยูนิตพลังงาน「หญ้า ไฟ น้ำ」=Unit Energy GrassFireWater; ยูนิตพลังงาน「สายฟ้า พลังจิต โลหะ」=Unit Energy LightningPsychicMetal; วิคทินี◇=Victini ◇
ป่าโทคิวะ=Viridian Forest; โวลเคเนียน◇=Volcanion ◇; เด็นจิ=Volkner; ค้อนออกทีหลัง=Wait and See Hammer; วอร์ปเอนเนอร์จี้=Warp Energy
พลังงานวีคการ์ด=Weakness Guard Energy; อุทยานภูเขาไฟเวล่า=Wela Volcano Park; ช่างเชื่อม=Welder; ไวท์คิวเรม GX=White Kyurem GX; ไวท์คิวเรม=White Kyurem
อากาเนะ=Whitney; วิคเค=Wicke; อิตสึกิ=Will; คทาต่อความหวัง=Wishful Baton; เขาวงกตแห่งความพิศวง◇=Wondrous Labyrinth ◇; เซอเนียส◇=Xerneas ◇; ฮิกานะ=Zinnia
รอยัลมาสก์=The Masked Royal
`);

/** Приставки и механики имён покемонов: «|» — место вида. */
export const CHINESE_FRAMES: Array<[string, string]> = parse(`
<玛俐的>|ex=Marnie's | ex; 超级|ex=Mega |ex; 超级| ex=Mega | ex; M|EX=M |-EX; 光辉|=Radiant |; 光辉 |=Radiant |; 火箭队的|=Team Rocket's |; 火箭队的|ex=Team Rocket's | ex
阿罗拉 |=Alolan |; 阿罗拉 |GX=Alolan |-GX; 阿罗拉 |ex=Alolan | ex; 究极|=Ultra |; 究极|GX=Ultra |-GX; 暗黑|=Black |; 焰白|=White |; 焰白|GX=White |-GX
| 拂晓之翼=Dawn Wings |; | 拂晓之翼GX=Dawn Wings |-GX; | 黄昏之鬃=Dusk Mane |; | 黄昏之鬃GX=Dusk Mane |-GX
| 碧草面具=Teal Mask |; | 碧草面具ex=Teal Mask | ex; | 火灶面具=Hearthflame Mask |; | 火灶面具ex=Hearthflame Mask | ex; | 水井面具=Wellspring Mask |; | 水井面具ex=Wellspring Mask | ex
| 础石面具=Cornerstone Mask |; | 础石面具ex=Cornerstone Mask | ex; 阿响的|=Ethan's |; 阿响的|ex=Ethan's | ex; |(银河)=| G; |GX=|-GX; |EX=|-EX; |LV.X=| LV.X
`);

export const KOREAN: Array<[string, string]> = parse(`
페어리드롭=Fairy Drop; 기계장치암=Windup Arm; 재앙의 상자=Box of Disaster; 스피드 번개 에너지=Speed Lightning Energy; 호러 초 에너지=Horror Psychic Energy; 캡쳐 에너지=Capture Energy
하이드 악 에너지=Hiding Darkness Energy; 파워풀 무색 에너지=Powerful Colorless Energy; 아로마 풀 에너지=Aromatic Grass Energy; 스톤 격투 에너지=Stone Fighting Energy; 워시 물 에너지=Wash Water Energy
코팅 강철 에너지=Coating Metal Energy; 낡은컴퓨터=Old PC; 닮은벨=Familiar Bell; 알쏭달쏭 통조림=Suspicious Food Tin; 빅파라솔=Big Parasol; 응원Y나팔=Yell Horn; 뭉게뭉게 스모크=Billowing Smoke
슛스타디움=Wyndon Stadium; 키르쿠스 온천=Circhester Bath; 녹슨검=Rusted Sword; 녹슨방패=Rusted Shield; 볼가이=Ball Guy; 모젤란=Cara Liss; 내화글러브=Fire-Resistant Gloves
브레이크글러브=Crushing Gloves; 정의글러브=Justified Gloves; 제초글러브=Weeding Gloves; 내치기글러브=Cleansing Gloves; 헌터글러브=Hunting Gloves; 국화=Agatha; 즈미=Siebold
달과 태양의 배지=Moon & Sun Badge; 리본 배지=Ribbon Badge; 스노리프 배지=Snow Leaf Badge; 엘리멘탈 배지=Elemental Badge; 로토무도감=Rotom Dex; 그레이트포션=Great Potion; 스타디움 내비=Stadium Nav
릴리에의 삐삐인형=Lillie's Poké Doll; 수련의 낚싯대=Lana's Fishing Rod; 보미카=Roxie; 태그콜=Tag Call; 비스트나이트=Beastite; 섬 순례 증표=Island Challenge Amulet; 부활초=Life Herb
이스케이프 보드=Escape Board; 소원의 바통=Wishful Baton; 웅의 트레이닝=Brock's Training; 이슬의 물 다루기=Misty's Water Command; 웅의 회색시티 체육관=Brock's Pewter City Gym
이슬의 블루시티 체육관=Misty's Cerulean City Gym; 오래된 껍질화석=Antique Dome Fossil; 오래된 비밀의호박=Antique Old Amber; 오래된 조개화석=Antique Helix Fossil
기술머신 암습=Technical Machine: Blindside; 기술머신 에너지터보=Technical Machine: Turbo Energize; 만병통치제=Full Heal; 플러스파워=PlusPower; 날개화석=Plume Fossil; 덮개화석=Cover Fossil
라이브캐스터=Xtransceiver; PP에이드=Ether; 자전거=Bicycle; 크리스털 에지=Crystal Edge; 크리스털 월=Crystal Wall; 플라스마단의 몬스터볼=Team Plasma Ball; 생명의 물방울=Life Dew
리버설 트리거=Reversal Trigger; 백은거울=Silver Mirror; 뿌리화석 릴링=Root Fossil Lileep; 실버뱅글=Silver Bangle; G부스터=G Booster; G스코프=G Scope; 커다란망토=Giant Cape
마그마단의 수퍼볼=Team Magma's Great Ball; 아쿠아단의 수퍼볼=Team Aqua's Great Ball; 마그마포인터=Magma Pointer; 아쿠아디퓨저=Aqua Diffuser; 마그마단의 간부=Team Magma Admin
마그마단의 조무래기=Team Magma Grunt; 아쿠아단의 간부=Team Aqua Admin; 아쿠아단의 조무래기=Team Aqua Grunt; 마그마단의 비밀기지=Team Magma's Secret Base; 아쿠아단의 비밀기지=Team Aqua's Secret Base
더블 마그마 에너지=Double Magma Energy; 더블 아쿠아 에너지=Double Aqua Energy; 배틀컴프레서(플레어단 기어)=Battle Compressor Team Flare Gear; 대타출동로봇(플레어단 기어)=Robo Substitute Team Flare Gear
타깃휘슬(플레어단 기어)=Target Whistle Team Flare Gear; 재인=Brigette; 코르니=Korrina; 비주기의 계획=Giovanni's Scheme; 차원의 계곡=Dimension Valley; 스카이필드=Sky Field
메인터넌스=Maintenance; 툴스트립=Tool Retriever; 지느러미화석=Sail Fossil; 턱화석=Jaw Fossil; 빛나는가운=Sparkling Robe; 마운틴링=Mountain Ring; 트레이닝센터=Training Center; 속임수 동전=Trick Coin
PP맥스=Max Elixir; 시간의퍼즐=Puzzle of Time; 투혼의 샅바=Fighting Fury Belt; 파열벌룬=Bursting Balloon; 넘실거리는 큰바다=Rough Seas; 사일런트랩=Silent Lab; 플래시 에너지=Flash Energy
배드 에너지=Dangerous Energy; 주누운박사=Cedric Juniper; 버디버디 레스큐=Buddy-Buddy Rescue; 리저브티켓=Reserved Ticket; 월륜의 제단=Altar of the Moone; 일륜의 제단=Altar of the Sunne
파이어메모리=Fire Memory; 일렉트릭메모리=Electric Memory; 사이킥메모리=Psychic Memory; 파이팅메모리=Fighting Memory; 그래스메모리=Grass Memory; 워터메모리=Water Memory
루어볼=Lure Ball; 프렌드볼=Friend Ball; 에너지 순환장치=Energy Recycle System; 포켓 내비=PokéNav; 규토리장인=Apricorn Maker; 땅밑탐험대=Underground Expedition; 레인보우브러시=Rainbow Brush
아슬아슬포션=Last Chance Potion; 허슬벨트=Hustle Belt; 카일리=Kahili; 페어리참(초)=Fairy Charm Psychic; 페어리참(격투)=Fairy Charm Fighting; 페어리참(드래곤)=Fairy Charm Dragon
페어리참(번개)=Fairy Charm Lightning; 페어리참 특성=Fairy Charm Ability; 데인저러스 드릴=Dangerous Drill; 일렉차저=Electrocharger; 메탈고글=Metal Goggles; 르마탱=Morgan; 라쥬르네=Dana
르수아르=Evelyn; 라뉴이=Nita; 깜짝박스=Surprise Box; 은밀후드=Stealthy Hood; 메가캐처=Mega Catcher; 화석채굴키트=Fossil Excavation Kit; 껍질화석 투구=Dome Fossil Kabuto
조개화석 암나이트=Helix Fossil Omanyte; 비튼스푼=Bent Spoon; 에너지파우치=Energy Pouch; 기력의덩어리=Max Revive; 진화사이다=Evosoda; 불꽃토치=Fiery Torch; 프로텍트큐브=Protection Cube
에코암=Eco Arm; 페인트롤러=Paint Roller; 역경보험=Adversity Policy; 승리의 훈장=Victory Medal; 에너지 재생=Energy Restore; 만병통치제W=Double Full Heal; 에너지 패치=Energy Pickup
종수의 공헌=Palmer's Contribution; 미정이의 부탁=Marley's Request; 구멍뚫기삽=Hole-Digging Shovel; 제트=Jett; 초련&담죽=Sabrina & Brycen; 반디나=Honey; 평온의 공원=Peaceful Park; 코코=Koko
통째로 삼켜진 피카츄=Swallowed up Pikachu; 보스놀이 피카츄 로켓단=Pretend Boss Pikachu; 보스놀이 피카츄 아쿠아단=Pretend Boss Pikachu; 보스놀이 피카츄 마그마단=Pretend Boss Pikachu
보스놀이 피카츄 갤럭시단=Pretend Boss Pikachu; 보스놀이 피카츄 플라스마단=Pretend Boss Pikachu; 보스놀이 피카츄 플레어단=Pretend Boss Pikachu; 보스놀이 피카츄 스컬단=Pretend Boss Pikachu
빅토리링=Victory Ring; 빅토리컵=Victory Cup; 승리의 메달=Victory Medal; 지우의 피카츄=Ash's Pikachu; 마박사=Professor Rowan; 엄마의 배려=Mom's Kindness; 버블코트=Bubble Coat; 워프포인트=Warp Point
축하 팡파레=Celebratory Fanfare; 로열마스크=The Masked Royal; 챔피언스 페스티벌=Champions Festival; 럭셔리볼=Luxury Ball; 포케드로어+=Poké Drawer +; 포케힐러+=Poké Healer +; 난천의 생각=Cynthia's Feelings
선단신전=Snowpoint Temple; 하드마운틴=Stark Mountain; 스피드 스타디움=Speed Stadium; 포켓몬 도감 HANDY910is=Pokédex HANDY910is; 오박사의 방문=Professor Oak's Visit; 특수 악 에너지=Darkness Energy
라이벌=Rival; 이수진의 검색=Bebe's Search; 월광의 스타디움=Moonlight Stadium; 멀티 에너지=Multi Energy; 테오키스 노말폼=Deoxys Normal Forme; 테오키스 어택폼=Deoxys Attack Forme
테오키스 디펜스폼=Deoxys Defense Forme; 테오키스 스피드폼=Deoxys Speed Forme; 부적금화=Amulet Coin; 포켓트레=Poké Radar; 갤럭시단의 내기=Team Galactic's Wager; 새벽의 스타디움=Dawn Stadium
포켓몬레스큐=Pokémon Rescue; 수희의 제비뽑기=Felicity's Drawing; 사이클론 에너지=Cyclone Energy; 도롱충이 초목도롱=Burmy Plant Cloak; 도롱충이 모래땅도롱=Burmy Sandy Cloak; 도롱충이 슈레도롱=Burmy Trash Cloak
도롱마담 초목도롱=Wormadam Plant Cloak; 도롱마담 모래땅도롱=Wormadam Sandy Cloak; 도롱마담 슈레도롱=Wormadam Trash Cloak; 프레미어볼=Premier Ball
해당의 리서치=Roseanne's Research; 추억의 열매=Memory Berry; 지하탐험대=Underground Expedition; 리커버 에너지=Recover Energy; 힐러 에너지=Heal Energy; 밤의 메인터넌스=Night Maintenance
갤럭시단의 마스=Team Galactic's Mars; 호수의 결계=Lake Boundary; 오박사의 힌트=Professor Oak's Hint; 로켓단 등장!=Here Comes Team Rocket!; 배틀시티=Battle City; 핸드스코프=Hand Scope
치유의날개옷=Healing Scarf; 트로바=Trevor; 활력제=Revitalizer; 고지카=Olympia; 시트론=Clemont; 헤비부츠=Heavy Boots; 올나이트파티=All-Night Party; 에너지리셋=Energy Reset
매혹의포플레=Captivating Poké Puff; 로토무셀카봉=Roto-Stick; 빌리오&나리아=Billy & O'Nare; 로켓단의 최면장치=Team Rocket's Hypnotizer; 역경글러브=Struggle Gloves; 윽우지로봇=Cram-o-matic; 허탕보험=Blunder Policy
매운맛 스파이시 카레=Spicy Seasoned Curry; 현이=Riley; 라벤박사=Professor Laventon; 구멍파기형제=Digging Duo; 울트라볼=Beast Ball; 리턴라벨=Return Label; 송호 오=Samson Oak; 에너지 스피너=Energy Spinner
이명벨=Ear-Ringing Bell; 특수 강철 에너지=Metal Energy; 리포터=Reporter; 맥실러의 열혈=Crasher Wake's Passion; 코르니의 진심=Korrina's Determination; 요시다 경부보=Detective Yoshida; 그리=Grisham; 루디=Lida; 강연의 퀴즈쇼=Blaine's Quiz Show; 민화=Erika; 드래곤Z 드래곤크루=Dragonium Z: Dragon Claw; 무지개꽃=Rainbow Flower; 아머드 뮤츠=Armored Mewtwo; 알로라텅구리GX=Alolan Marowak-GX
밤의 포켓몬센터=Night Pokémon Center; 승리의 징표=Victory Symbol; 승리의 증표=Victory Medal; 파라다이스 리조트=Paradise Resort; 공중날기 피카츄 V=Flying Pikachu V; 공중날기 피카츄 VMAX=Flying Pikachu VMAX; 파도타기 피카츄 V=Surfing Pikachu V; 파도타기 피카츄 VMAX=Surfing Pikachu VMAX
오래된 뿌리화석=Antique Root Fossil; 오래된 지느러미화석=Antique Sail Fossil; 오래된 두개의화석=Antique Skull Fossil; 오래된 방패의화석=Antique Armor Fossil; 지우개굴닌자 EX=Ash-Greninja-EX
`);
export const KOREAN_FRAMES: Array<[string, string]> = parse(`
오리진 | VSTAR=Origin Forme | VSTAR; 백마 | VMAX=Ice Rider | VMAX; 흑마 | VMAX=Shadow Rider | VMAX; 히스이 | VSTAR=Hisuian | VSTAR; 히스이 |=Hisuian |; 가라르 | VMAX=Galarian | VMAX
알로라 | VSTAR=Alolan | VSTAR; 알로라|GX=Alolan |-GX; 공중날기 | VMAX=Flying | VMAX; 파도타기 | VMAX=Surfing | VMAX; 일격 | VMAX=Single Strike | VMAX; 연격 | VMAX=Rapid Strike | VMAX; 찬란한 히스이 |=Radiant Hisuian |; 찬란한 |=Radiant |; | LV.X=| LV.X; | VMAX=| VMAX; | VSTAR=| VSTAR
`);

/** Японские тренеры и энергии, чьё английское имя ни товар, ни карта с тем же именем не подсказали: сверены по художнику и тексту. */
export const OFFICIAL_ENGLISH: Array<[string, string]> = parse(`
勝利のしるし=Victory Symbol; くろおび=Karate Belt; あまいミツ=Sweet Honey; ポケギア3.0=Pokégear 3.0; ブレンドエネルギー草炎超悪=Blend Energy Grass Fire Psychic Darkness; ブレンドエネルギー水雷闘鋼=Blend Energy Water Lightning Fighting Metal
おたすけベル=Call Bell; ぼうがいレター=Meddling Memo; 重力玉=Gravity Gemstone; 偉大な大樹=Grand Tree; ロケット団のおじゃまロボ=Team Rocket's Bother-Bot; とりかえチケット=Redeemable Ticket
つりざおMAX=Max Rod; トレジャーガジェット=Treasure Tracker; おいわいファンファーレ=Celebratory Fanfare; ロケット団のさいみん装置=Team Rocket's Hypnotizer; リーリエのピッピ人形=Lillie's Poké Doll
アロマ草エネルギー=Aromatic Grass Energy; スピード雷エネルギー=Speed Lightning Energy; ホラー超エネルギー=Horror Psychic Energy; ロック闘エネルギー=Rocky Fighting Energy
テレパス超エネルギー=Telepathic Psychic Energy; マグネット鋼エネルギー=Magnetic Metal Energy; ボルト雷エネルギー=Voltaic Lightning Energy
ユニットエネルギー草炎水=Unit Energy GrassFireWater; ユニットエネルギー雷超鋼=Unit Energy LightningPsychicMetal; ユニットエネルギー闘悪妖=Unit Energy FightingDarknessFairy
超ブーストエネルギー=Super Boost Energy ◇; ビーストエネルギー=Beast Energy ◇; ワンダーラビリンス=Wondrous Labyrinth ◇; アカギ=Cyrus ◇; ヒコウZエアスラッシュ=Flyinium Z: Air Slash
古びたかいの化石=Antique Helix Fossil; 古びたひみつのコハク=Antique Old Amber; バトルコンプレッサー=Battle Compressor Team Flare Gear; バトルコンプレッサー（フレア団ギア）=Battle Compressor Team Flare Gear
ターゲットホイッスル（フレア団ギア）=Target Whistle Team Flare Gear; みがわりロボ（フレア団ギア）=Robo Substitute Team Flare Gear
逆境ほけん=Adversity Policy; 危ない廃墟=Risky Ruins; ヒートバーナー=Blowtorch; ギーマの一手=Grimsley's Move; バトルコロシアム=Battle Cage; ぶあついうろこ=Thick Scale; 夜の鉱山=Nighttime Mine
大漁ネット=Great Haul Net; 変化の書=Transformation Tome; ごうかいボム=Tremendous Bomb; リトライバッジ=Backtrack Badge; カスミの元気=Misty's Vitality; 化石採掘場=Fossil Quarry
おいしいおむすび=Tasty Rice Ball; ぼうけんのランタン=Adventure Lantern; 伝説の海溝=Legendary Trench; 伝説の溶岩洞=Legendary Pyroduct
`);

export const JAPANESE: Array<[string, string]> = parse(`
勝利の勲章=Victory Medal; ビクトリーリング=Victory Ring; ビクトリーリング（金）=Victory Ring; ビクトリーリング（銀）=Victory Ring; ビクトリーリング（銅）=Victory Ring; ジムバッジ=Gym Badge; ビクトリーカップ=Victory Cup
チャンピオンズフェスティバル=Champions Festival; ライバル=Rival; シロナの想い=Cynthia's Feelings; バクのトレーニング=Buck's Training; トロピカルウインド=Tropical Wind; ハマナのリサーチ=Roseanne's Research
夜のメンテナンス=Night Maintenance; トロピカルビーチ=Tropical Beach; スピードスタジアム=Speed Stadium; トロピカルタイダルウェーブ=Tropical Tidal Wave; ギンガ団の賭け=Team Galactic's Wager; 湖の結界=Lake Boundary
ギンガ団のマーズ=Team Galactic's Mars; プレミアボール=Premier Ball; おまもりこばん=Amulet Coin; スージーの抽選=Felicity's Drawing; 月光のスタジアム=Moonlight Stadium; 夜明けのスタジアム=Dawn Stadium
コール・エネルギー=Call Energy; ヒーラー・エネルギー=Heal Energy; リカバー・エネルギー=Recover Energy; バブルコート=Bubble Coat; ポケトレ=Poké Radar; ワザマシン　TS-1=Technical Machine TS-1; ワザマシン　TS-2=Technical Machine TS-2
夜のポケモンセンター=Night Pokémon Center; 化石発掘員=Fossil Excavator; ポケモンパルシティ=Pokémon PalCity; ミラクル・ダイヤモンド=Miracle Diamond; ミステリアス・パール=Mysterious Pearl
タッチ交換！=Touch Exchange!; バトルロードスタジアム=Battle Road Stadium; チャンピオンズリーグ=Champions League
キッサキしんでん=Snowpoint Temple; ハードマウンテン=Stark Mountain; 幻影のゾロア=Zorua; 幻影のゾロアーク=Zoroark; ピッチのピカチュウ=Pitch's Pikachu
`);
