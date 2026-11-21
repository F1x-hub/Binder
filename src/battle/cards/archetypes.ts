import type { AttackArchetype } from '../contract';

/**
 * Словарь архетипов: какая общая анимация подходит атаке по словам в её английском имени.
 * Из него скрипт scripts/battle/build-attack-anims.ts собирает таблицу attack-anims.json
 * по всем английским атакам TCGdex, а в рантайме он же узнаёт имена, которых в таблице нет
 * (атаки из сетов, вышедших после сборки). Импортов, кроме типов, нет: файл читает и Node.
 *
 * Порядок правил важен, берётся первое совпадение. Сначала финишеры (GX, VSTAR, G-Max), потом
 * форма удара (кулак, пинок, укус, рез, клюв, хвост), потом лучи и снаряды, потом стихии,
 * в конце общий таран. «Fire Punch» — кулак, а цвет огня анимация берёт из типа атаки.
 */
export type NamedArchetype = Exclude<AttackArchetype, 'typeGeneric'>;

type Rule = { archetype: NamedArchetype; words: string };

/**
 * Слова через «|». Слово без «*» узнаётся целиком и с окончаниями -s, -es, -ed, -ing, -er, -ers;
 * «*» в конце — любое продолжение («punch*» — «Punches», «Puncher»). Граница слова стоит
 * с обеих сторон, поэтому «ram» не узнаёт «Rampage». Пробел в слове — любой пробел.
 */
const RULES: Rule[] = [
  { archetype: 'finisher', words: "gx|vstar|g-max|max|ultimate|final|finale|apocalypse|armageddon|ragnarok|judgment|judgement|catastroph*|annihilat*|oblivion|cataclysm*|extinction" },
  { archetype: 'punch', words: "punch*|fist*|jab|uppercut|knuckle*|chop|karate|hammer arm|hammer in|mach|smack*|clobber|pummel|pound|wallop|whack|thump|box*|haymaker|brick break|palm|lariat|beat up|beatdown|bludgeon|focus blast|cross chop|beat|hook|counter|whap down|superpower|submission|thrash" },
  { archetype: 'kick', words: "kick*|stomp*|trample|stamp*|hop|jump*|leap*|bounce|dropkick|heel*|hoof*|pounce|stampede|tread|low sweep|high horsepower|sweep*|trip over|trip*" },
  { archetype: 'bite', words: "bite*|biting|fang*|gnaw*|chomp*|crunch*|nibble*|jaw*|munch*|devour*|gobble*|feast|swallow|gulp|chew*|teeth|tooth" },
  { archetype: 'slash', words: "claw*|slash*|scratch*|cut|cuts|cutter|cutting|blade*|edge|scythe|sword*|razor|cleave|swipe*|slice*|scissor*|pincer*|pinch|nip|rend|tear|rip|shred*|carve*|sickle|saber|sabre|guillotine|vicegrip|vice grip|crabhammer|stab*|spear*|lance|pierce*|piercing|horn*|fury attack|needle*|spike*|sting*|thorn*|quill*|barb*|talon*|sharp*|hack*|vise grip|twineedle|joust|grind*|pike|gouging|gouge*|axe|nom-nom-nom incisors|incisor*|chip off" },
  { archetype: 'peck', words: "peck*|beak|wing*|drill*|aerial*|sky attack|fly|flying|flight|glide|swoop|dive|dive bomb|brave bird|feather*|plume*|soar*|flap*|flutter*|acrobatics|strafe|nosedive|roost|flitter" },
  { archetype: 'tail', words: "tail*|slap*|whip*|lash*|vine*|tentacle*|wrap|bind|constrict*|squeeze|tangle*|entangle*|coil*|lick*|tongue|clutch|drag off|doubleslap|hang down|lock up|swing around|hug|bear hug|headlock|pull|pull out|tickle|gooey thread|thread*|string*|web*|silk*" },
  { archetype: 'beam', words: "beam*|ray|rays|laser*|cannon*|buster|burst*|blast*|pulse|psybeam|spectrum|prism*|photon*|gleam*|discharge|emission|particle*|luster purge|purge|nova|trinity nova" },
  { archetype: 'projectile', words: "sphere*|orb|orbs|bomb*|missile*|bullet*|throw*|toss*|launch*|shoot*|shot|shots|fling*|hurl*|pellet*|bonemerang|boomerang|arrow*|dart*|javelin|spit*|snipe*|sniper|volley|barrage|bombard*|grenade|artillery|projectile*|catapult|sling*|pitch|lob|meteor*|comet*|shooting star|ball|balls|juggling|present" },
  { archetype: 'fire', words: "fire*|flame*|flaming|flare*|blaze*|blazing|burn*|heat*|ember*|inferno|scorch*|magma|lava|incinerat*|combust*|eruption|erupt*|volcan*|pyro*|smolder*|smoulder*|singe*|sear*|kindl*|ignit*|torch*|bonfire|wildfire|hellfire|sizzl*|roast*|cinder*|explosion|explode|explosive|kaboom|detonat*|fireworks|crimson|live coal|coal*|will-o-wisp|wisp*|selfdestruct|self-destruct|stoke*|melt*|backfire|boomburst" },
  { archetype: 'water', words: "water*|aqua*|hydro*|splash*|surf*|wave*|bubble*|tide*|tidal|rain*|torrent|geyser|squirt|spray|soak*|drench*|flood*|deluge|tsunami|whirlpool|ocean|sea|marine|river|stream|drip*|drizzle|downpour|puddle|wet|mist|steam|brine|shower|gush*|spout|fountain|jet|ink*|scald|undertow|riptide|maelstrom|swim*|blot|drool*|splatter*|lap up" },
  { archetype: 'ice', words: "ice|icy|frost*|freez*|frozen|blizzard|snow*|hail*|cold|chill*|glacia*|glacier|avalanche|icicle*|sleet|frigid|polar|arctic|winter|crystal*|diamond|aurora|permafrost|cryo*|cool*" },
  { archetype: 'lightning', words: "thunder*|bolt*|shock*|spark*|volt*|electr*|lightning|zap*|plasma|static|ampere|amp|tesla|jolt*|crackl*|ion|voltage|dynamo|generator|watt*|surge|nuzzle|disconnect|overclock|zzzt|gigashock|gigavolt|circuit*|wire*|cell*|current" },
  { archetype: 'grass', words: "leaf|leaves|leafage|seed*|grass*|petal*|solar*|bloom*|pollen|spore*|root*|flower*|wood*|forest|branch*|bud|blossom*|sprout*|herb*|plant*|nectar|honey|fruit*|berry|berries|apple|nut|nuts|acorn|bark|log|tree*|timber|jungle|thicket|moss|fern|mushroom|fungus|bamboo|cotton|weed*|thistle|ivy|lotus|rose|floral|garden|harvest|photosynthesis|synthesis|powder*|aroma*|fragran*|perfume|scent|growth|nutrient*" },
  { archetype: 'poison', words: "poison*|toxic*|toxin*|venom*|sludge*|acid*|smog|gas|corrod*|corros*|stench|stink*|foul|miasma|ooze|slime|goo|muck|filth*|garbage|trash|pollut*|contamin*|noxious|plague|infect*|virus|germ*|rot|rotten|decay|putrid|grime|sewage|venoshock|smogscreen|toxwhip" },
  { archetype: 'psychic', words: "psychic*|psy*|mind*|hypno*|teleport*|confus*|dream*|telekin*|future*|telepath*|esp|mental|brain*|thought*|illusion*|mirage|trance|mystic*|magic*|spell*|myster*|miracle|cosmic|cosmo*|astral|space|galax*|zen|meditat*|amnesia|barrier|reflect|light screen|extrasensory|kinesis|gravity|warp*|distort*|dimension*|time|aura|spirit*|soul*|ethereal|weird|strange|eerie|bizarre|baffl*|bewilder*|perplex*|metronome|mini-metronome|disable|copy|mimic|headache|foresight|prophecy|star chronos|chronos|spatial*|subspace*|kaleidostorm|mix-up|fortunate eye" },
  { archetype: 'dark', words: "dark*|shadow*|night*|nightmare|evil|ghost*|curse*|phantom*|haunt*|spite*|grudge|malic*|wicked|sinister|vile|fear*|terror*|horror*|scare*|spook*|creep*|lurk*|sneak*|ambush|trick*|feint|deceit|deceiv*|steal*|thief|thieve*|pilfer*|pickpocket|rob|robbery|loot*|plunder*|snatch*|bully|bullying|torment*|taunt*|foul play|knock off|payback|pursuit|assurance|revenge|vengeance|retaliat*|vendetta|hex|jinx|doom|despair|gloom|abyss|void|hollow|grave*|tomb*|crypt|coffin|death|deadly|demise|reaper|wraith|specter|spectre|poltergeist|ectoplasm|astonish|ominous|black*|obsidian|eclipse|dusk|fake out|nasty plot|hide|surprise|filch|fade out|pester|scary face|blindside|daunt|dread*|assassin*|tyrannical hole|jealous*|last respects|lost march|impound|shakedown|obstruct" },
  { archetype: 'rock', words: "rock*|stone*|boulder*|quake*|earth*|ground*|sand*|mud*|dig|digging|landslide|tremor*|bone*|rumble|crumble|cave*|tunnel*|fissure|crevice|crater|pebble*|gravel|dirt|dust*|clay|soil|terra*|geo*|seism*|rubble|debris|rockslide|power gem|ancient power|fossil*|amber|mountain*|cliff|canyon|desert|dune|mineral|gem|gems|jewel*|granite|marble|bedrock|bulldoze|magnitude|burrow*|collapse|accelerock|cragalanche|land scoop|dredge up" },
  { archetype: 'metal', words: "metal*|iron*|steel*|gear*|magnet*|mirror*|chrome|alloy|gyro*|machine*|mech*|robot*|cog*|screw*|rivet*|anchor*|chain*|armor*|armour*|shield*|plate|bronze|copper|silver|gold*|platinum|titanium|mercury|engine|motor*|turbo|piston|wrench|anvil|forge|ingot|coin*|medal|trophy|pay day|gadget*|repulsor*" },
  { archetype: 'dragon', words: "dragon*|draco*|outrage|roar of time|spacial rend|wyvern|wyrm|serpent|draconic" },
  { archetype: 'fairy', words: "fairy*|faerie*|moon*|dazzl*|sparkl*|twinkl*|charm*|kiss*|sweet*|light|lights|shine*|shining|glow*|glitter*|shimmer*|lovely|love*|heart*|cute*|adorable|pretty|beauty|beautiful|grace*|elegan*|ribbon*|wish*|blessing|bless*|angel*|holy|divine|sacred|celestial|heaven*|pixie|sugar|candy|cream|cake|dessert|rainbow|harmony|smile|giggle|laugh*|happy|joy*|cheer*|delight*|frolic|wink|attract*|enchant*|glamour|glamor|fluff*|cuddle|snuggle|play rough|allure|crown opal|opal|captivate|precious touch|exciting dance|bright tone|star requiem" },
  { archetype: 'wind', words: "wind*|gust*|tornado*|hurricane*|cyclone*|whirl*|breeze*|air|airs|storm*|tempest|typhoon|gale|squall|twister|vortex|blow|blows|blowing|blow away|puff*|breath*|exhale|inhale|fan|draft|sky|cloud*|fog|haze|smoke*|vapor|vapour|aero*|jet stream|updraft|spin*|twirl*|rotat*|swirl*|spiral*" },
  { archetype: 'sound', words: "roar*|howl*|sing|sings|singing|song*|screech*|cry|cries|voice*|chant*|echo*|growl*|sound*|shout*|yell*|scream*|shriek*|bellow*|wail*|whistle*|hum|humming|buzz*|chirp*|squeak*|squeal*|bark|barks|barking|yap*|yelp*|hiss*|snarl*|grunt*|uproar|noise*|noisy|loud|clang*|bell*|gong|drum*|rhythm|music*|melod*|tune|serenade|lullaby|ballad|chorus|choir|concert|encore|applause|clap*|chime*|sonic*|ultrasonic|supersonic|resonan*|vibrat*|chatter*|babble|rant|boom|mumble|round|mad party|eeeeeeek|tone-deaf|sob*|party" },
  { archetype: 'sleep', words: "sleep*|yawn*|lull*|snore*|doze|nap|naps|napping|slumber*|drows*|hypnosis|rest|tired|lazy|laze|idle|lounge|relax*|daze*|dizzy|stun*|paraly*|numb*|faint|swoon|tranquil*|sedat*|sooth*|calm|mellow|slack off|slow*|sluggish|hold still|spacing out|float up|famished" },
  { archetype: 'heal', words: "heal*|recover*|drain*|absorb*|leech*|regenerat*|restor*|refresh*|cure*|remedy|medic*|potion|first aid|nurse|mend*|repair*|revive*|resurrect*|renew*|rejuvenat*|replenish*|recharge|milk*|drink*|moonlight|morning sun|sip|siphon*|vampir*|life|vital*|shed skin|super absorption|feelin' fine" },
  { archetype: 'buff', words: "harden*|focus*|swords dance|work up|power up|amp up|boost*|build up|bulk up|pump*|charge up|prepare*|ready|gear up|rev up|warm up|stretch*|flex*|pose|stance|guard*|defen*|defense curl|withdraw|agility|double team|minimize|stockpile|curl*|brace|endure*|toughen*|fortify|strengthen*|empower*|enhance*|enrage*|rage|fury|furious|anger|angry|berserk|frenzy|tantrum|outburst|wrath|glare*|stare*|leer|intimidat*|threat*|menac*|bravado|courage|brave*|valor|valiant|heroic|hero*|pride|proud|honor|honour|noble|royal*|majest*|confront|stiffen|expand|swagger|rigidify|scrunch|tighten up|protect|motivate|hard face|endeavor|facade|shell trap|victory symbol|all out|spring back" },
  { archetype: 'summon', words: "call*|search*|collect*|gather*|summon*|find*|dig up|ascension|evolution|evolv*|invit*|lure|bait|beckon|recruit*|rally|assemble|muster|reinforce*|backup|family|friend*|team*|crew|gang|pack|herd|flock|swarm|horde|colony|troop|squad|clan|tribe|group|allies|ally|partner*|companion*|buddy|helper*|minion*|recall|reunion|reunite|forage|scavenge|rummage|explore|discover*|seek*|hunt*|track*|sniff*|detect*|look*|peek|scout*|pick*|pluck|draw|deal|shuffle|stash|hoard|supply|deliver*|carry|transport|union gain|lead|multiply|follow me|helping hand|baton pass|fetch|procurement|replace|send back|bench manipulation|add on|bail out|cleaning up|division|prize count|damage change" },
  { archetype: 'energy', words: "energy|charge|charging|attach*|power|powerful|overload*|supercharg*|core|reactor|battery|fuel|kinetic|force|might|mighty|strength|strong|muscle|energize|cell connector" },
  { archetype: 'tackle', words: "tackle*|ram|rams|ramming|headbutt*|head butt|body slam|rush*|charg*|crash*|smash*|slam*|bash*|impact*|takedown|take down|press*|collide|collision|bump*|butt|shove|push*|plow|barge|bulldoz*|steamroll*|run over|dash*|sprint*|run|running|race|zoom|speed*|quick*|rapid*|swift*|fast|haste|blitz*|lunge*|hurtle|fall|drop*|crush*|squash*|flatten*|mash*|batter*|hammer|wreck*|demolish*|destroy*|ruin|devastat*|ravage|rampage*|riot|havoc|mayhem|chaos|brawl*|scuffle|struggle|wrestl*|grapple|sumo|judo|martial|combat|clash|duel|assault|attack|onslaught|raid|invade|siege|overwhelm*|overpower*|break*|crack*|shatter*|bop|nudge|knock*|hit|hits|strike*|body|weight|heavy|giant|mega|colossal|titanic|massive|bulk|bulky|big|roll|rolls|rollout|rolling|tumble|flop|flail*|corner|overrun|return|u-turn|derail|headbang|reverse thrust|first impression|touchdown|bring down|rout|riotous beating|tough swing|brutal swing|swing|wrack down|slight intrusion|intrusion|bug out|eat sloppily|last resort|ride of the high king|boyfriends|caturday|damage beat|scrap short|rumbling wires|dangerous toxwhip|illusory impulse|pain amplifier|nullifying zero|twin shotels|odor sleuth" },
];

function compile(words: string): RegExp {
  const parts = words
    .split('|')
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean)
    .map((word) => {
      const open = word.endsWith('*');
      const stem = (open ? word.slice(0, -1) : word).replace(/[.*+?^${}()[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
      return open ? `${stem}[a-z]*` : `${stem}(?:s|es|ed|ing|er|ers)?`;
    });
  return new RegExp(`(?:^|[^a-z])(?:${parts.join('|')})(?![a-z])`);
}

const COMPILED = RULES.map((rule) => ({ archetype: rule.archetype, test: compile(rule.words) }));

/** Ключ имени атаки: нижний регистр, без диакритики, апострофы и пробелы в одном виде. */
export function attackNameKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Архетип по английскому имени атаки; null — словарь имени не узнал. */
export function archetypeByName(name: string): NamedArchetype | null {
  const key = attackNameKey(name);
  if (!key) return null;
  for (const rule of COMPILED) if (rule.test.test(key)) return rule.archetype;
  return null;
}

/**
 * Иероглифы, кана и хангыль в напечатанном имени: для атак без английского имени (у китайских
 * карт КНР его нет). Грубее английского словаря, но лучше общей анимации по типу.
 */
const CJK_RULES: Array<{ archetype: NamedArchetype; test: RegExp }> = [
  { archetype: 'finisher', test: /GX|VSTAR|极巨|キョダイ|ダイマックス/u },
  { archetype: 'punch', test: /拳|パンチ|ナックル|チョップ|펀치|주먹/u },
  { archetype: 'kick', test: /蹴|踢|キック|踏|킥|밟/u },
  { archetype: 'bite', test: /牙|咬|噛|かみつ|かじ|キバ|이빨|물기|깨물/u },
  { archetype: 'slash', test: /爪|斩|斬|切|裂|刃|剣|劍|剑|ツメ|クロー|スラッシュ|カッター|針|针|발톱|베기|칼/u },
  { archetype: 'peck', test: /啄|つつく|翼|つばさ|ウイング|羽|날개|쪼기/u },
  { archetype: 'tail', test: /尾|しっぽ|テール|鞭|ムチ|藤|缠|꼬리|채찍/u },
  { archetype: 'beam', test: /光线|光線|ビーム|砲|炮|レーザー|激光|光束|빔|광선/u },
  { archetype: 'projectile', test: /弹|弾|ボール|ミサイル|爆弾|投げ|投掷|射|矢|볼|탄/u },
  { archetype: 'fire', test: /火|炎|焰|燃|焼|烧|熱|热|フレイム|ファイア|불|화염/u },
  { archetype: 'water', test: /水|波|泡|潮|雨|ハイドロ|アクア|물|파도|거품/u },
  { archetype: 'ice', test: /冰|氷|冻|凍|雪|霜|ふぶき|아이스|얼음|눈보라/u },
  { archetype: 'lightning', test: /雷|电|電|ボルト|スパーク|サンダー|번개|전기/u },
  { archetype: 'grass', test: /叶|葉|草|花|种|種|根|森|リーフ|풀|잎|꽃|씨앗/u },
  { archetype: 'poison', test: /毒|ポイズン|ヘドロ|독/u },
  { archetype: 'psychic', test: /念|精神|超能|サイコ|사이코|염동/u },
  { archetype: 'dark', test: /暗|影|恶|悪|黑|黒|闇|シャドー|ダーク|어둠|그림자/u },
  { archetype: 'rock', test: /岩|石|大地|砂|沙|ストーン|ロック|바위|땅|모래/u },
  { archetype: 'metal', test: /钢|鋼|铁|鉄|メタル|アイアン|강철/u },
  { archetype: 'dragon', test: /龙|竜|龍|ドラゴン|드래곤/u },
  { archetype: 'fairy', test: /妖精|フェアリー|ムーン|요정/u },
  { archetype: 'wind', test: /风|風|旋|ウインド|바람|회오리/u },
  { archetype: 'sound', test: /吼|歌|声|聲|ほえ|うた|ボイス|노래|울음/u },
  { archetype: 'sleep', test: /睡|眠|ねむ|あくび|잠|수면/u },
  { archetype: 'heal', test: /回复|回復|治|吸取|吸収|ドレイン|회복|흡수/u },
  { archetype: 'buff', test: /强化|強化|蓄力|ためる|気合|집중|강화/u },
  { archetype: 'summon', test: /呼|召|找|探|集|よびだ|仲間|부르|찾/u },
  { archetype: 'energy', test: /能量|エネルギー|에너지/u },
  { archetype: 'tackle', test: /撞|冲|衝|突|体当|たいあたり|タックル|ぶつか|돌진|박치기|몸통/u },
];

/** Архетип по напечатанному имени на японском, китайском или корейском; null — не узнан. */
export function archetypeByPrintedName(name: string): NamedArchetype | null {
  const key = name.normalize('NFKC');
  if (!key.trim()) return null;
  for (const rule of CJK_RULES) if (rule.test.test(key)) return rule.archetype;
  return null;
}
