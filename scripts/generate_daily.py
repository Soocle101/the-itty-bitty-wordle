import json
import os
import random
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
ARCHIVE_DIR = DATA_DIR / "archive"
HISTORY_FILE = ROOT / "scripts" / "used_history.json"

DATA_DIR.mkdir(parents=True, exist_ok=True)
ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)

PST = timezone(timedelta(hours=-8))
NOW_PST = datetime.now(PST)
TODAY = NOW_PST.strftime("%Y-%m-%d")
WEEKDAY = NOW_PST.weekday()  # 0=Mon .. 6=Sun

DIFFICULTY_SCHEDULE = {
    0: {"level": 3, "label": "Monday Workup", "multiplier": 1.2},
    1: {"level": 3, "label": "Tuesday Workup", "multiplier": 1.25},
    2: {"level": 4, "label": "Wednesday Push", "multiplier": 1.35},
    3: {"level": 5, "label": "Thursday Peak", "multiplier": 1.5},
    4: {"level": 5, "label": "Friday Gauntlet", "multiplier": 1.5},
    5: {"level": 1, "label": "Saturday Reset", "multiplier": 1.0},
    6: {"level": 2, "label": "Sunday Warmup", "multiplier": 1.1},
}
TODAY_DIFF = DIFFICULTY_SCHEDULE[WEEKDAY]

WORDSMITH_ANSWERS = [
    "ABIDE","ACORN","ADAPT","ADMIT","AGILE","ALARM","ALBUM","ALERT","ALIEN","ALIGN",
    "ALOFT","AMBER","AMPLE","ANGEL","ANGLE","ANKLE","APPLE","APRON","ARENA","ARGUE",
    "ARISE","ARMOR","AROMA","ARROW","ASSET","ATLAS","ATONE","AUDIO","AUDIT","AVOID",
    "AWAKE","AWARD","AWARE","BADGE","BAKER","BASIC","BASIN","BATCH","BEACH","BEARD",
    "BEAST","BEGIN","BEING","BENCH","BERRY","BIRTH","BLACK","BLADE","BLAME","BLANK",
    "BLAST","BLAZE","BLEND","BLESS","BLIND","BLOCK","BLOOM","BLOWN","BOARD","BOAST",
    "BONUS","BOOST","BOUND","BRAIN","BRAKE","BRAND","BRAVE","BREAD","BREAK","BREED",
    "BRICK","BRIDE","BRIEF","BRING","BRISK","BROAD","BROKE","BROOK","BROWN","BRUSH",
    "BUILD","BUILT","BURST","CABIN","CABLE","CAMEL","CANAL","CANDY","CARGO","CARRY",
    "CARVE","CATCH","CAUSE","CEDAR","CHAIN","CHAIR","CHALK","CHAMP","CHANT","CHARM",
    "CHART","CHASE","CHEAP","CHECK","CHEEK","CHESS","CHEST","CHIEF","CHILD","CHILL",
    "CHOIR","CHORD","CIVIC","CLAIM","CLASH","CLASS","CLEAN","CLEAR","CLERK","CLICK",
    "CLIFF","CLIMB","CLOCK","CLOSE","CLOTH","CLOUD","COACH","COAST","COMET","CORAL",
    "COUCH","COUNT","COURT","COVER","CRAFT","CRANE","CRASH","CRAVE","CREAM","CREEK",
    "CREST","CRISP","CROSS","CROWD","CROWN","CRUSH","CURVE","CYCLE","DAILY","DANCE",
    "DEALT","DEBUG","DECAY","DECOR","DELAY","DELTA","DENSE","DEPTH","DERBY","DIGIT",
    "DINER","DITCH","DIVER","DODGE","DOUBT","DOUGH","DRAFT","DRAIN","DRAMA","DRANK",
    "DRAWN","DREAM","DRESS","DRIFT","DRILL","DRINK","DRIVE","DROVE","DYING","EAGER",
    "EAGLE","EARLY","EARTH","EIGHT","ELBOW","ELDER","ELECT","ELITE","EMBER","EMPTY",
    "ENEMY","ENJOY","ENTER","ENTRY","EQUAL","EQUIP","ERASE","ERROR","EVENT","EVERY",
    "EXACT","EXILE","EXIST","EXTRA","FABLE","FAINT","FAITH","FALSE","FANCY","FAULT",
    "FAVOR","FEAST","FENCE","FERRY","FEVER","FIBER","FIELD","FIFTH","FIGHT","FINAL",
    "FIRST","FLAME","FLASH","FLEET","FLESH","FLINT","FLOAT","FLOCK","FLOOD","FLOOR",
    "FLORA","FLOUR","FLUID","FLUSH","FOCAL","FOCUS","FORCE","FORGE","FORTH","FOUND",
    "FRAME","FRANK","FRAUD","FRESH","FRONT","FROST","FRUIT","FULLY","FUNGI","GAUGE",
    "GHOST","GIANT","GIVEN","GLADE","GLASS","GLEAM","GLIDE","GLOBE","GLOOM","GLORY",
    "GLOVE","GRACE","GRADE","GRAIN","GRAND","GRANT","GRAPE","GRAPH","GRASP","GRASS",
    "GRAVE","GREAT","GREEN","GREET","GRIEF","GRILL","GRIND","GROAN","GROOM","GROUP",
    "GROVE","GROWN","GUARD","GUESS","GUEST","GUIDE","GUILD","HABIT","HANDY","HAPPY",
    "HARSH","HASTE","HAVEN","HEART","HEAVY","HEDGE","HELLO","HENCE","HOBBY","HONEY",
    "HONOR","HORSE","HOTEL","HOUSE","HUMAN","HUMOR","IDEAL","IMAGE","INDEX","INNER",
    "INPUT","IRONY","ISSUE","IVORY","JELLY","JEWEL","JOINT","JUDGE","JUICE","KNIFE",
    "KNOCK","KNOWN","LABEL","LABOR","LANCE","LARGE","LASER","LATER","LAUGH","LAYER",
    "LEARN","LEASE","LEAST","LEAVE","LEGAL","LEMON","LEVEL","LIGHT","LIMIT","LINEN",
    "LIVER","LOCAL","LODGE","LOGIC","LOOSE","LOVER","LOWER","LOYAL","LUCKY","LUNAR",
    "LUNCH","MAGIC","MAJOR","MAKER","MANOR","MAPLE","MARCH","MATCH","MAYOR","MEDAL",
    "MEDIA","MERCY","MERGE","MERIT","METAL","METER","MIDST","MIGHT","MINOR","MINUS",
    "MIXED","MODEL","MODEM","MONEY","MONTH","MORAL","MOTOR","MOUNT","MOUSE","MOUTH",
    "MOVIE","MUSIC","NAVAL","NERVE","NEVER","NIGHT","NOBLE","NOISE","NORTH","NOTCH",
    "NOVEL","NURSE","OCEAN","OFFER","OFTEN","OLIVE","ONION","OPERA","ORBIT","ORDER",
    "ORGAN","OTHER","OUGHT","OUTER","OWNER","OXIDE","PAINT","PANEL","PANIC","PAPER",
    "PARTY","PASTA","PATCH","PAUSE","PEACE","PEACH","PEARL","PEDAL","PHASE","PHONE",
    "PHOTO","PIANO","PIECE","PILOT","PITCH","PIVOT","PLACE","PLAIN","PLANE","PLANT",
    "PLATE","PLAZA","PLEAD","PLUCK","POINT","POLAR","POUND","POWER","PRESS","PRICE",
    "PRIDE","PRIME","PRINT","PRIOR","PRIZE","PROBE","PRONE","PROOF","PROUD","PROVE",
    "PULSE","PUNCH","PUPIL","QUEEN","QUERY","QUEST","QUEUE","QUICK","QUIET","QUILT",
    "QUOTA","QUOTE","RADAR","RADIO","RAISE","RALLY","RANCH","RANGE","RAPID","RATIO",
    "REACH","REACT","READY","REALM","REBEL","REFER","REIGN","RELAX","RELAY","RELIC",
    "RENEW","REPLY","RIDER","RIDGE","RIFLE","RIGHT","RIGID","RIVAL","RIVER","ROAST",
    "ROBOT","ROCKY","ROUGE","ROUGH","ROUND","ROUTE","ROYAL","RURAL","SAINT","SALAD",
    "SCALE","SCARE","SCENE","SCENT","SCOPE","SCORE","SCOUT","SCRAP","SEIZE","SENSE",
    "SERVE","SEVEN","SHADE","SHAKE","SHALL","SHAME","SHAPE","SHARE","SHARK","SHARP",
    "SHEEP","SHEER","SHEET","SHELF","SHELL","SHIFT","SHINE","SHIRT","SHOCK","SHOOT",
    "SHORE","SHORT","SHOUT","SHOWN","SIGHT","SINCE","SKILL","SLATE","SLICE","SLIDE",
    "SLOPE","SMALL","SMART","SMILE","SMOKE","SOLAR","SOLID","SOLVE","SOUND","SOUTH",
    "SPACE","SPARE","SPARK","SPEAK","SPEED","SPELL","SPEND","SPICE","SPIKE","SPINE",
    "SPLIT","SPOKE","SPORT","SPRAY","SQUAD","STACK","STAFF","STAGE","STAIN","STAKE",
    "STAMP","STAND","STARE","START","STATE","STEAM","STEEL","STEEP","STEER","STERN",
    "STICK","STILL","STOCK","STONE","STOOD","STORE","STORM","STORY","STOVE","STRAP",
    "STRAW","STRIP","STUCK","STUDY","STUFF","STYLE","SUGAR","SUITE","SUNNY","SUPER",
    "SURGE","SWAMP","SWEAR","SWEET","SWIFT","SWING","SWORD","TABLE","TASTE","TEACH",
    "TEMPO","THANK","THEFT","THEME","THERE","THICK","THING","THINK","THIRD","THORN",
    "THREE","THROW","THUMB","TIGER","TIGHT","TIMER","TITLE","TODAY","TOKEN","TOPIC",
    "TOTAL","TOUCH","TOUGH","TOWER","TRACE","TRACK","TRADE","TRAIL","TRAIN","TRAIT",
    "TREAT","TREND","TRIAL","TRIBE","TRICK","TROOP","TRUCK","TRULY","TRUNK","TRUST",
    "TRUTH","TWICE","UNCLE","UNDER","UNION","UNITE","UNITY","UNTIL","UPPER","UPSET",
    "URBAN","USAGE","USUAL","VALID","VALUE","VALVE","VAULT","VENUE","VERSE","VIDEO",
    "VIGOR","VIRAL","VISIT","VITAL","VIVID","VOCAL","VOICE","VOTER","WAGON","WATCH",
    "WATER","WEAVE","WHEEL","WHERE","WHICH","WHILE","WHITE","WHOLE","WHOSE","WIDEN",
    "WIDTH","WORLD","WORRY","WORSE","WORST","WORTH","WOULD","WOUND","WRITE","WRONG",
    "YIELD","YOUNG","YOUTH","ZEBRA"
]

def word_hardness(word):
    rare = sum(1 for ch in word if ch in "JQXZKVWY")
    dupes = 5 - len(set(word))
    vowels = sum(1 for ch in word if ch in "AEIOU")
    score = rare * 2 + dupes * 1.5 + (1 if vowels <= 1 else 0)
    if score <= 0.5:
        return 1
    if score <= 1.5:
        return 2
    if score <= 2.5:
        return 3
    if score <= 3.5:
        return 4
    return 5

COUNTRIES = [
    {"code":"USA","name":"United States","lat":39.8,"lon":-98.5,"tier":1},
    {"code":"CAN","name":"Canada","lat":56.1,"lon":-106.3,"tier":1},
    {"code":"MEX","name":"Mexico","lat":23.6,"lon":-102.5,"tier":1},
    {"code":"BRA","name":"Brazil","lat":-14.2,"lon":-51.9,"tier":1},
    {"code":"ARG","name":"Argentina","lat":-38.4,"lon":-63.6,"tier":2},
    {"code":"CHL","name":"Chile","lat":-35.6,"lon":-71.5,"tier":2},
    {"code":"PER","name":"Peru","lat":-9.1,"lon":-75.0,"tier":2},
    {"code":"COL","name":"Colombia","lat":4.5,"lon":-74.2,"tier":2},
    {"code":"GBR","name":"United Kingdom","lat":55.3,"lon":-3.4,"tier":1},
    {"code":"FRA","name":"France","lat":46.2,"lon":2.2,"tier":1},
    {"code":"DEU","name":"Germany","lat":51.1,"lon":10.4,"tier":1},
    {"code":"ITA","name":"Italy","lat":41.8,"lon":12.5,"tier":1},
    {"code":"ESP","name":"Spain","lat":40.4,"lon":-3.7,"tier":1},
    {"code":"PRT","name":"Portugal","lat":39.3,"lon":-8.2,"tier":2},
    {"code":"NLD","name":"Netherlands","lat":52.1,"lon":5.2,"tier":2},
    {"code":"BEL","name":"Belgium","lat":50.5,"lon":4.4,"tier":3},
    {"code":"CHE","name":"Switzerland","lat":46.8,"lon":8.2,"tier":2},
    {"code":"AUT","name":"Austria","lat":47.5,"lon":14.5,"tier":3},
    {"code":"POL","name":"Poland","lat":51.9,"lon":19.1,"tier":2},
    {"code":"SWE","name":"Sweden","lat":60.1,"lon":18.6,"tier":2},
    {"code":"NOR","name":"Norway","lat":60.4,"lon":8.4,"tier":2},
    {"code":"FIN","name":"Finland","lat":61.9,"lon":25.7,"tier":2},
    {"code":"ISL","name":"Iceland","lat":64.9,"lon":-19.0,"tier":2},
    {"code":"IRL","name":"Ireland","lat":53.4,"lon":-8.2,"tier":2},
    {"code":"GRC","name":"Greece","lat":39.0,"lon":21.8,"tier":2},
    {"code":"TUR","name":"Turkey","lat":38.9,"lon":35.2,"tier":2},
    {"code":"UKR","name":"Ukraine","lat":48.3,"lon":31.1,"tier":2},
    {"code":"ROU","name":"Romania","lat":45.9,"lon":24.9,"tier":3},
    {"code":"CZE","name":"Czechia","lat":49.8,"lon":15.4,"tier":3},
    {"code":"HUN","name":"Hungary","lat":47.1,"lon":19.5,"tier":3},
    {"code":"EGY","name":"Egypt","lat":26.8,"lon":30.8,"tier":1},
    {"code":"MAR","name":"Morocco","lat":31.7,"lon":-7.0,"tier":2},
    {"code":"NGA","name":"Nigeria","lat":9.0,"lon":8.6,"tier":2},
    {"code":"KEN","name":"Kenya","lat":-0.02,"lon":37.9,"tier":2},
    {"code":"ZAF","name":"South Africa","lat":-30.5,"lon":22.9,"tier":1},
    {"code":"ETH","name":"Ethiopia","lat":9.1,"lon":40.4,"tier":3},
    {"code":"GHA","name":"Ghana","lat":7.9,"lon":-1.0,"tier":4},
    {"code":"TZA","name":"Tanzania","lat":-6.3,"lon":34.8,"tier":3},
    {"code":"SAU","name":"Saudi Arabia","lat":23.8,"lon":45.0,"tier":2},
    {"code":"ARE","name":"United Arab Emirates","lat":23.4,"lon":53.8,"tier":3},
    {"code":"ISR","name":"Israel","lat":31.0,"lon":34.8,"tier":3},
    {"code":"JOR","name":"Jordan","lat":30.5,"lon":36.2,"tier":4},
    {"code":"IND","name":"India","lat":20.5,"lon":78.9,"tier":1},
    {"code":"CHN","name":"China","lat":35.8,"lon":104.1,"tier":1},
    {"code":"JPN","name":"Japan","lat":36.2,"lon":138.2,"tier":1},
    {"code":"KOR","name":"South Korea","lat":35.9,"lon":127.7,"tier":2},
    {"code":"THA","name":"Thailand","lat":15.8,"lon":100.9,"tier":2},
    {"code":"VNM","name":"Vietnam","lat":14.0,"lon":108.2,"tier":2},
    {"code":"IDN","name":"Indonesia","lat":-0.7,"lon":113.9,"tier":2},
    {"code":"MYS","name":"Malaysia","lat":4.2,"lon":101.9,"tier":3},
    {"code":"PHL","name":"Philippines","lat":12.8,"lon":121.7,"tier":2},
    {"code":"PAK","name":"Pakistan","lat":30.3,"lon":69.3,"tier":2},
    {"code":"AUS","name":"Australia","lat":-25.2,"lon":133.7,"tier":1},
    {"code":"NZL","name":"New Zealand","lat":-40.9,"lon":174.8,"tier":2},
    {"code":"CUB","name":"Cuba","lat":21.5,"lon":-77.7,"tier":2},
    {"code":"CRI","name":"Costa Rica","lat":9.7,"lon":-83.7,"tier":3},
    {"code":"PAN","name":"Panama","lat":8.5,"lon":-80.7,"tier":3},
    {"code":"VEN","name":"Venezuela","lat":6.4,"lon":-66.5,"tier":3},
    {"code":"ECU","name":"Ecuador","lat":-1.8,"lon":-78.1,"tier":3},
    {"code":"BOL","name":"Bolivia","lat":-16.2,"lon":-63.5,"tier":4},
    {"code":"URY","name":"Uruguay","lat":-32.5,"lon":-55.7,"tier":4},
    {"code":"DNK","name":"Denmark","lat":56.2,"lon":9.5,"tier":3},
    {"code":"HRV","name":"Croatia","lat":45.1,"lon":15.2,"tier":4},
    {"code":"SRB","name":"Serbia","lat":44.0,"lon":21.0,"tier":4},
    {"code":"BGR","name":"Bulgaria","lat":42.7,"lon":25.4,"tier":4},
    {"code":"SVK","name":"Slovakia","lat":48.6,"lon":19.6,"tier":5},
    {"code":"LTU","name":"Lithuania","lat":55.1,"lon":23.8,"tier":5},
    {"code":"LVA","name":"Latvia","lat":56.8,"lon":24.6,"tier":5},
    {"code":"EST","name":"Estonia","lat":58.5,"lon":25.0,"tier":5},
    {"code":"KAZ","name":"Kazakhstan","lat":48.0,"lon":66.9,"tier":3},
    {"code":"MNG","name":"Mongolia","lat":46.8,"lon":103.8,"tier":3},
    {"code":"NPL","name":"Nepal","lat":28.3,"lon":84.1,"tier":3},
    {"code":"LKA","name":"Sri Lanka","lat":7.8,"lon":80.7,"tier":4},
    {"code":"SGP","name":"Singapore","lat":1.3,"lon":103.8,"tier":4},
    {"code":"TWN","name":"Taiwan","lat":23.6,"lon":120.9,"tier":3},
    {"code":"DZA","name":"Algeria","lat":28.0,"lon":1.6,"tier":3},
    {"code":"TUN","name":"Tunisia","lat":33.8,"lon":9.5,"tier":4},
    {"code":"SEN","name":"Senegal","lat":14.4,"lon":-14.4,"tier":5},
    {"code":"UGA","name":"Uganda","lat":1.3,"lon":32.2,"tier":4},
    {"code":"ZWE","name":"Zimbabwe","lat":-19.0,"lon":29.1,"tier":4},
    {"code":"NAM","name":"Namibia","lat":-22.9,"lon":18.4,"tier":5},
    {"code":"BWA","name":"Botswana","lat":-22.3,"lon":24.6,"tier":5},
    {"code":"MDG","name":"Madagascar","lat":-18.7,"lon":46.8,"tier":3}
]

LINKS_POOL = [
    {"level":1,"title":"THINGS WITH RINGS","words":["SATURN","ONION","TREE","CIRCUS"]},
    {"level":1,"title":"KEYBOARD KEYS","words":["SHIFT","ENTER","ESCAPE","TAB"]},
    {"level":1,"title":"COFFEE DRINKS","words":["LATTE","MOCHA","ESPRESSO","AMERICANO"]},
    {"level":1,"title":"CHESS PIECES","words":["ROOK","BISHOP","KNIGHT","PAWN"]},
    {"level":1,"title":"TYPES OF PASTA","words":["PENNE","FUSILLI","RIGATONI","ORZO"]},
    {"level":1,"title":"CARD GAMES","words":["POKER","BRIDGE","HEARTS","SPADES"]},
    {"level":1,"title":"PLANETS","words":["MARS","VENUS","MERCURY","NEPTUNE"]},
    {"level":1,"title":"SHADES OF BLUE","words":["NAVY","COBALT","TEAL","INDIGO"]},
    {"level":2,"title":"THINGS YOU CAN PITCH","words":["TENT","IDEA","BASEBALL","VOICE"]},
    {"level":2,"title":"THINGS THAT ARE SHARP","words":["CHEDDAR","KNIFE","WIT","TACK"]},
    {"level":2,"title":"PARTS OF A BOOK","words":["SPINE","INDEX","CHAPTER","JACKET"]},
    {"level":2,"title":"CAR PARTS","words":["HOOD","TRUNK","CLUTCH","PISTON"]},
    {"level":2,"title":"THINGS THAT CRASH","words":["WAVE","BROWSER","PARTY","MARKET"]},
    {"level":2,"title":"UNITS OF TIME","words":["SECOND","MINUTE","ERA","EPOCH"]},
    {"level":2,"title":"THINGS WITH TEETH","words":["COMB","SAW","ZIPPER","GEAR"]},
    {"level":2,"title":"POKER ACTIONS","words":["FOLD","CALL","RAISE","CHECK"]},
    {"level":3,"title":"WORDS BEFORE 'BOARD'","words":["SKATE","CHALK","DASH","SPRING"]},
    {"level":3,"title":"WORDS AFTER 'COLD'","words":["TURKEY","SHOULDER","CASE","FRONT"]},
    {"level":3,"title":"WORDS BEFORE 'LIGHT'","words":["FLASH","SPOT","MOON","TRAFFIC"]},
    {"level":3,"title":"WORDS BEFORE 'STONE'","words":["MILE","KEY","LIME","COBBLER"]},
    {"level":3,"title":"WORDS AFTER 'DEAD'","words":["END","LINE","LOCK","PAN"]},
    {"level":3,"title":"WORDS BEFORE 'HOUSE'","words":["GREEN","POWER","WARE","ROUGH"]},
    {"level":3,"title":"WORDS BEFORE 'SHOT'","words":["MUG","SLING","LONG","SNAP"]},
    {"level":3,"title":"WORDS AFTER 'BLACK'","words":["JACK","SMITH","BIRD","OUT"]},
    {"level":4,"title":"HOMOPHONES OF NUMBERS","words":["WON","ATE","FOR","TOO"]},
    {"level":4,"title":"HIDDEN GEMS","words":["OPALINE","RUBYCON","JADED","PEARLY"]},
    {"level":4,"title":"___ WORK","words":["CLOCK","NET","FRAME","PATCH"]},
    {"level":4,"title":"PALINDROMES","words":["RADAR","LEVEL","KAYAK","CIVIC"]},
    {"level":4,"title":"STARTS WITH A BODY PART","words":["HANDSOME","LEGEND","ARMPIT","HEADWAY"]},
    {"level":4,"title":"SILENT 'K' WORDS","words":["KNEE","KNACK","KNEAD","KNOB"]},
    {"level":4,"title":"ANAGRAMS OF 'STOP'","words":["POTS","TOPS","SPOT","OPTS"]},
    {"level":4,"title":"GREEK LETTERS","words":["ALPHA","DELTA","OMEGA","SIGMA"]}
]

CW_BANK = {
    3: [("ACE","Top card"),("ACT","Stage segment"),("AGE","Era"),("AID","Help"),("AIR","Atmosphere"),
        ("ANT","Colony insect"),("APE","Primate"),("ARC","Curved path"),("ARM","Limb"),("ART","Gallery work"),
        ("ASH","Fireplace residue"),("ASK","Inquire"),("ATE","Dined"),("AWE","Wonder"),("BAD","Naughty"),
        ("BAG","Tote"),("BAR","Pub"),("BAT","Night flyer"),("BED","Mattress frame"),("BEE","Honey maker"),
        ("BET","Wager"),("BIT","Tiny piece"),("BOX","Carton"),("BUS","Transit vehicle"),("CAB","Taxi"),
        ("CAN","Tin container"),("CAP","Hat"),("CAR","Sedan or coupe"),("CAT","Feline"),("COB","Corn core"),
        ("COD","Atlantic fish"),("COG","Gear tooth"),("COP","Officer"),("COW","Dairy animal"),("CRY","Weep"),
        ("CUP","Mug"),("CUT","Slice"),("DAM","River barrier"),("DAY","24 hours"),("DEN","Fox home"),
        ("DEW","Morning moisture"),("DIG","Excavate"),("DIM","Faint"),("DOG","Canine"),("DOT","Pixel"),
        ("DRY","Arid"),("DUE","Owed"),("EAR","Hearing organ"),("EAT","Consume"),("EEL","Slippery fish"),
        ("EGG","Omelet base"),("ELK","Large deer"),("ELM","Shade tree"),("END","Finish"),("ERA","Historical period"),
        ("EVE","Night before"),("EYE","Vision organ"),("FAN","Admirer"),("FAR","Distant"),("FIG","Sweet fruit"),
        ("FIN","Shark appendage"),("FIR","Evergreen"),("FIT","In shape"),("FLY","Soar"),("FOG","Thick mist"),
        ("FOX","Sly mammal"),("FRY","Cook in oil"),("FUN","Enjoyment"),("FUR","Animal coat"),("GAP","Opening"),
        ("GAS","Fuel"),("GEM","Jewel"),("GUM","Chewing treat"),("GYM","Workout spot"),("HAM","Deli meat"),
        ("HAT","Cap"),("HEN","Female chicken"),("HIP","Trendy"),("HIT","Strike"),("HOG","Pig"),
        ("HOP","Jump"),("HOT","Scorching"),("HUB","Center"),("HUG","Embrace"),("HUT","Shack"),
        ("ICE","Frozen water"),("ICY","Frosty"),("INK","Pen fluid"),("INN","Cozy lodge"),("ION","Charged atom"),
        ("IVY","Climbing vine"),("JAM","Fruit spread"),("JAR","Mason container"),("JAW","Mandible"),("JET","Fast plane"),
        ("JOB","Occupation"),("JOG","Light run"),("JOY","Delight"),("KEY","Lock opener"),("KID","Child"),
        ("KIT","Tool set"),("LAB","Science room"),("LAP","Track circuit"),("LAW","Statute"),("LEG","Table support"),
        ("LID","Top cover"),("LIP","Rim"),("LOG","Timber piece"),("LOT","Parking area"),("LOW","Not high"),
        ("MAP","Atlas page"),("MAT","Floor pad"),("MIX","Blend"),("MOB","Crowd"),("MOD","Game tweak"),
        ("MOP","Floor cleaner"),("MUD","Wet dirt"),("MUG","Coffee cup"),("NAP","Short sleep"),("NET","Mesh trap"),
        ("NEW","Unused"),("NOD","Agree silently"),("NOR","Neither's partner"),("NUT","Almond or pecan"),("OAK","Acorn tree"),
        ("OAR","Rowing paddle"),("OAT","Porridge grain"),("ODD","Peculiar"),("OIL","Lubricant"),("OLD","Ancient"),
        ("ONE","Single"),("ORB","Sphere"),("ORE","Raw metal"),("OWL","Nocturnal bird"),("PAD","Notepad"),
        ("PAN","Skillet"),("PAW","Dog foot"),("PEA","Green pod veggie"),("PEN","Writing tool"),("PET","Companion animal"),
        ("PIE","Baked dessert"),("PIG","Barnyard animal"),("PIN","Bowling target"),("PIT","Peach center"),("POD","Pea shell"),
        ("POT","Soup vessel"),("PRO","Expert"),("PUB","Tavern"),("PUG","Flat-faced dog"),("PUN","Play on words"),
        ("PUP","Young dog"),("RAG","Cleaning cloth"),("RAM","Male sheep"),("RAN","Sprinted"),("RAT","Rodent"),
        ("RAW","Uncooked"),("RAY","Beam of light"),("RED","Crimson"),("RIB","Cage bone"),("RIM","Wheel edge"),
        ("ROD","Fishing pole"),("ROW","Line of seats"),("RUG","Carpet"),("RUN","Jog"),("RYE","Bread grain"),
        ("SAD","Blue"),("SAP","Tree fluid"),("SAT","Rested on a chair"),("SAW","Cutting tool"),("SEA","Ocean"),
        ("SET","Collection"),("SEW","Stitch"),("SHY","Timid"),("SIP","Drink slowly"),("SKI","Snow runner"),
        ("SKY","Heavens"),("SOB","Cry"),("SOD","Lawn turf"),("SON","Male heir"),("SOY","Tofu bean"),
        ("SPA","Resort"),("SPY","Secret agent"),("SUB","Hoagie"),("SUM","Total"),("SUN","Star at center"),
        ("TAB","Browser page"),("TAG","Label"),("TAN","Sunbronzed"),("TAP","Faucet"),("TAR","Asphalt"),
        ("TEA","Brewed leaves"),("TEN","Decade count"),("TIE","Neckwear"),("TIN","Metal can"),("TIP","Gratuity"),
        ("TOE","Foot digit"),("TON","2,000 pounds"),("TOP","Summit"),("TOW","Haul"),("TOY","Plaything"),
        ("TUB","Bath"),("TUG","Pull hard"),("TWO","Pair"),("URN","Vase"),("USE","Employ"),
        ("VAN","Cargo vehicle"),("VAT","Large tank"),("VET","Animal doctor"),("VIA","By way of"),("VOW","Solemn promise"),
        ("WAG","Tail motion"),("WAR","Conflict"),("WAX","Candle material"),("WEB","Spider trap"),("WET","Damp"),
        ("WIG","Hairpiece"),("WIN","Triumph"),("WIT","Clever humor"),("WOE","Sorrow"),("WOK","Stir-fry pan"),
        ("WON","Came in first"),("YAK","Tibetan ox"),("YAM","Sweet potato"),("YAW","Side-to-side motion"),("YES","Affirmative"),
        ("YET","So far"),("ZAP","Zing"),("ZEN","Calm mindset"),("ZIP","Fasten"),("ZOO","Animal park")],
    4: [("ABLE","Capable"),("ACID","pH under 7"),("ACRE","Land unit"),("AGED","Matured"),("AIDE","Assistant"),
        ("ALLY","Partner"),("ALOE","Soothing plant"),("ALSO","In addition"),("ALTO","Choir voice"),("AMID","Surrounded by"),
        ("ANEW","Freshly"),("ARCH","Bridge curve"),("AREA","Zone"),("ARID","Desert-like"),("ARMY","Military force"),
        ("ARTS","Fine ___"),("ATOM","Matter unit"),("AUNT","Uncle's spouse"),("AUTO","Car"),("AVID","Enthusiastic"),
        ("AXIS","Graph line"),("BABY","Infant"),("BACK","Rear"),("BAKE","Cook bread"),("BALD","Hairless"),
        ("BALL","Sphere"),("BAND","Music group"),("BANK","Vault holder"),("BARK","Tree outer layer"),("BARN","Farm building"),
        ("BASE","Foundation"),("BATH","Tub soak"),("BEAM","Laser ray"),("BEAN","Coffee seed"),("BEAR","Grizzly"),
        ("BEAT","Rhythm"),("BELL","Chime"),("BELT","Waist strap"),("BEND","Curve"),("BEST","Top-rated"),
        ("BIKE","Two-wheeler"),("BIRD","Avian"),("BITE","Chomp"),("BLUE","Sky hue"),("BOAT","Vessel"),
        ("BODY","Torso"),("BOLD","Daring"),("BOLT","Lightning flash"),("BOND","Connection"),("BONE","Skeleton part"),
        ("BOOK","Novel"),("BOOT","Hiking footwear"),("BORN","Brought into life"),("BOSS","Manager"),("BOWL","Soup dish"),
        ("BULB","Lamp part"),("BURN","Scorch"),("BUSY","Occupied"),("CAFE","Bistro"),("CAGE","Bird enclosure"),
        ("CAKE","Birthday dessert"),("CALM","Serene"),("CAMP","Tent site"),("CARD","Ace or king"),("CARE","Tend to"),
        ("CART","Shopping trolley"),("CASE","Suitcase"),("CASH","Bills and coins"),("CAST","Actors list"),("CAVE","Cavern"),
        ("CELL","Battery unit"),("CHAT","Talk"),("CHEF","Kitchen boss"),("CHIP","Microprocessor"),("CITY","Metropolis"),
        ("CLAM","Shellfish"),("CLAY","Pottery earth"),("CLIP","Video snippet"),("CLUB","Golf stick"),("CLUE","Hint"),
        ("COAL","Fossil fuel"),("COAT","Winter jacket"),("CODE","Software script"),("COIN","Quarter or dime"),("COLD","Chilly"),
        ("CONE","Ice cream holder"),("COOK","Prepare food"),("COOL","Chilled"),("COPY","Duplicate"),("CORD","Power cable"),
        ("CORE","Apple center"),("CORN","Maize"),("COST","Price"),("COZY","Snug"),("CRAB","Beach crustacean"),
        ("CREW","Ship team"),("CROP","Harvest"),("CROW","Black bird"),("CUBE","Six-sided shape"),("CURE","Remedy"),
        ("CUTE","Adorable"),("DAMP","Slightly wet"),("DARE","Challenge"),("DARK","Unlit"),("DASH","Sprint"),
        ("DATA","Analytics info"),("DATE","Calendar day"),("DAWN","Sunrise"),("DEAL","Bargain"),("DEAR","Cherished"),
        ("DECK","Ship floor"),("DEEP","Profound"),("DEER","Venison source"),("DEMO","Trial version"),("DESK","Office table"),
        ("DIAL","Clock face"),("DICE","Craps cubes"),("DIET","Meal plan"),("DIME","Ten cents"),("DINE","Eat dinner"),
        ("DIRT","Soil"),("DISC","Frisbee shape"),("DISH","Plate"),("DIVE","Plunge"),("DOCK","Boat pier"),
        ("DOLL","Action figure"),("DOME","Capitol roof"),("DOOR","Entryway"),("DOSE","Medicine amount"),("DOWN","Not up"),
        ("DRAW","Sketch"),("DROP","Fall"),("DRUM","Percussion instrument"),("DUCK","Pond bird"),("DUEL","Sword fight"),
        ("DUET","Two-person song"),("DUNE","Sand hill"),("DUSK","Twilight"),("DUST","Shelf powder"),("DUTY","Obligation"),
        ("EACH","Apiece"),("EARN","Make money"),("EASE","Comfort"),("EAST","Sunrise direction"),("EASY","Simple"),
        ("ECHO","Canyon rebound"),("EDGE","Border"),("EDIT","Revise text"),("ELSE","Otherwise"),("EMIT","Give off"),
        ("EPIC","Grand tale"),("EVEN","Level"),("EVER","At any time"),("EXAM","Test"),("EXIT","Way out"),
        ("FACE","Visage"),("FACT","True statement"),("FADE","Dim slowly"),("FAIL","Flunk"),("FAIR","Just"),
        ("FAKE","Counterfeit"),("FALL","Autumn"),("FAME","Celebrity"),("FARM","Crop land"),("FAST","Speedy"),
        ("FATE","Destiny"),("FEAR","Fright"),("FEED","Nourish"),("FEEL","Sense"),("FEET","12-inch units"),
        ("FELT","Craft fabric"),("FERN","Frond plant"),("FILE","Folder item"),("FILL","Top off"),("FILM","Movie"),
        ("FIND","Locate"),("FINE","Penalty fee"),("FIRE","Blaze"),("FIRM","Company"),("FISH","Trout or salmon"),
        ("FIVE","Quintet count"),("FLAG","Banner"),("FLAT","Level"),("FLEW","Soared"),("FLIP","Toss a coin"),
        ("FLOW","Stream"),("FOAM","Sea froth"),("FOLD","Crease"),("FOLK","People"),("FONT","Typeface"),
        ("FOOD","Sustenance"),("FOOT","Ankle's end"),("FORD","River crossing"),("FORK","Utensil"),("FORM","Shape"),
        ("FORT","Stronghold"),("FOUR","Quartet count"),("FREE","No charge"),("FROG","Amphibian"),("FROM","Originating at"),
        ("FUEL","Gasoline"),("FULL","Packed"),("FUND","Finance"),("FUSE","Circuit safety"),("GAIN","Profit"),
        ("GAME","Chess or poker"),("GATE","Fence door"),("GEAR","Cogwheel"),("GENE","DNA segment"),("GIFT","Present"),
        ("GLAD","Happy"),("GLOW","Soft light"),("GLUE","Adhesive"),("GOAL","Target"),("GOAT","Mountain climber"),
        ("GOLD","24-karat metal"),("GOLF","Links sport"),("GONE","Departed"),("GOOD","Virtuous"),("GRAB","Snatch"),
        ("GRAY","Slate color"),("GREW","Expanded"),("GRID","Matrix"),("GRIN","Broad smile"),("GRIP","Firm hold"),
        ("GROW","Cultivate"),("GULF","Ocean bay"),("GUST","Wind burst"),("HAIR","Locks"),("HALF","50 percent"),
        ("HALL","Corridor"),("HALT","Stop"),("HAND","Palm and fingers"),("HANG","Suspend"),("HARD","Solid"),
        ("HARM","Damage"),("HARP","Stringed instrument"),("HATE","Detest"),("HAUL","Tow"),("HAVE","Possess"),
        ("HAWK","Bird of prey"),("HEAD","Cranium"),("HEAL","Recover"),("HEAR","Listen"),("HEAT","Warmth"),
        ("HEEL","Shoe back"),("HELD","Grasped"),("HELP","Assist"),("HERB","Basil or thyme"),("HERD","Cattle group"),
        ("HERE","In this spot"),("HERO","Champion"),("HIDE","Conceal"),("HIGH","Elevated"),("HIKE","Trail walk"),
        ("HILL","Knoll"),("HINT","Clue"),("HIRE","Employ"),("HOLD","Clutch"),("HOLE","Cavity"),
        ("HOME","Residence"),("HOOD","Engine cover"),("HOOK","Curve catch"),("HOPE","Optimism"),("HORN","Car honker"),
        ("HOST","Party thrower"),("HOUR","60 minutes"),("HUGE","Gigantic"),("HULL","Ship body"),("HUNT","Search for"),
        ("HURT","Injure"),("ICON","App symbol"),("IDEA","Concept"),("IDLE","Inactive"),("IDOL","Pop star"),
        ("INCH","2.54 cm"),("INFO","Details"),("INTO","Inside"),("IRON","Pressing appliance"),("ISLE","Small island"),
        ("ITEM","List entry"),("JADE","Green gemstone"),("JAZZ","Improvised music"),("JEEP","4x4 vehicle"),("JOIN","Connect"),
        ("JOKE","Punchline setup"),("JUMP","Leap"),("JUNE","Sixth month"),("JURY","Trial panel"),("JUST","Fair"),
        ("KEEN","Eager"),("KEEP","Retain"),("KICK","Boot"),("KIND","Generous"),("KING","Monarch"),
        ("KITE","Wind flyer"),("KNEE","Leg joint"),("KNEW","Was aware"),("KNOT","Tied loop"),("KNOW","Comprehend"),
        ("LACE","Shoe string"),("LACK","Shortage"),("LAKE","Freshwater body"),("LAMB","Young sheep"),("LAMP","Desk light"),
        ("LAND","Touch down"),("LANE","Highway strip"),("LAST","Final"),("LATE","Tardy"),("LAVA","Volcano flow"),
        ("LAWN","Front yard"),("LEAD","Guide"),("LEAF","Foliage"),("LEAN","Tilt"),("LEAP","Bound"),
        ("LEFT","Port side"),("LEND","Loan"),("LENS","Camera glass"),("LESS","Fewer"),("LIFE","Existence"),
        ("LIFT","Elevate"),("LIKE","Enjoy"),("LIME","Green citrus"),("LINE","Queue"),("LINK","Hyperlink"),
        ("LION","Savanna cat"),("LIST","Inventory"),("LIVE","Broadcast now"),("LOAD","Cargo"),("LOAN","Bank advance"),
        ("LOCK","Padlock"),("LOFT","Attic apartment"),("LOGO","Brand mark"),("LONE","Solitary"),("LONG","Extended"),
        ("LOOK","Gaze"),("LOOP","Circle"),("LORD","Nobleman"),("LOSE","Misplace"),("LOSS","Defeat"),
        ("LOST","Off course"),("LOUD","Noisy"),("LOVE","Adore"),("LUCK","Fortune"),("LUNG","Breathing organ"),
        ("LURE","Fishing bait"),("MADE","Crafted"),("MAIL","Postal letters"),("MAIN","Primary"),("MAKE","Create"),
        ("MALL","Shopping center"),("MANY","Numerous"),("MARK","Target"),("MASK","Disguise"),("MASS","Physics quantity"),
        ("MATE","Companion"),("MATH","Algebra & calculus"),("MAZE","Labyrinth"),("MEAL","Dinner or lunch"),("MEAN","Average"),
        ("MEAT","Protein"),("MEET","Gather"),("MELT","Thaw"),("MEMO","Office note"),("MENU","Diner list"),
        ("MESH","Netting"),("MILD","Gentle"),("MILE","5,280 feet"),("MILK","Dairy drink"),("MILL","Grain grinder"),
        ("MIND","Brain"),("MINE","Excavation site"),("MINT","Mojito herb"),("MISS","Fail to hit"),("MIST","Fine spray"),
        ("MODE","Setting"),("MOLD","Cast shape"),("MOOD","Vibe"),("MOON","Lunar orb"),("MORE","Additional"),
        ("MOST","Majority"),("MOTH","Night insect"),("MOVE","Relocate"),("MUCH","A lot"),("MUSE","Inspiration"),
        ("MUST","Have to"),("MYTH","Legend"),("NAIL","Hammer target"),("NAME","Title"),("NAVY","Fleet branch"),
        ("NEAR","Close by"),("NEAT","Tidy"),("NECK","Giraffe feature"),("NEED","Require"),("NEST","Bird home"),
        ("NEWS","Headlines"),("NEXT","Following"),("NICE","Pleasant"),("NINE","Baseball team size"),("NODE","Network point"),
        ("NONE","Zero"),("NOON","12:00 PM"),("NORM","Standard"),("NOSE","Snout"),("NOTE","Memo"),
        ("NOUN","Person, place, or thing"),("NOVA","Exploding star"),("NUMB","Without feeling"),("OATH","Pledge"),("OBEY","Follow rules"),
        ("ODDS","Probability"),("OILY","Greasy"),("OKAY","All right"),("OMEN","Sign"),("ONCE","One time"),
        ("ONLY","Solely"),("ONTO","Upon"),("OPEN","Unlocked"),("ORAL","Spoken"),("OVEN","Baking appliance"),
        ("OVER","Finished"),("PACE","Speed"),("PACK","Backpack"),("PAGE","Book leaf"),("PAID","Compensated"),
        ("PAIN","Ache"),("PAIR","Duo"),("PALE","Light-colored"),("PALM","Tropical tree"),("PANE","Window glass"),
        ("PARK","Green space"),("PART","Component"),("PASS","Overtake"),("PAST","History"),("PATH","Trail"),
        ("PEAK","Mountain top"),("PEAR","Orchard fruit"),("PEEL","Banana skin"),("PEER","Equal"),("PERK","Job benefit"),
        ("PEST","Nuisance"),("PICK","Select"),("PIER","Harbor walkway"),("PILE","Stack"),("PINE","Evergreen tree"),
        ("PINK","Rosy color"),("PIPE","Plumbing tube"),("PLAN","Blueprint"),("PLAY","Drama"),("PLOT","Storyline"),
        ("PLUG","Outlet insert"),("PLUS","Addition sign"),("POEM","Verse"),("POET","Writer of verse"),("POLE","North or South"),
        ("POLL","Survey"),("POND","Small lake"),("POOL","Swimming basin"),("POOR","Low-income"),("PORT","Harbor"),
        ("POSE","Model stance"),("POST","Fence stake"),("POUR","Decant"),("PRAY","Hope devoutly"),("PREY","Hunted animal"),
        ("PULL","Tug"),("PUMP","Air inflator"),("PURE","Unmixed"),("PUSH","Shove"),("QUIT","Resign"),
        ("QUIZ","Pop test"),("RACE","Sprint"),("RACK","Shelf"),("RAFT","Inflatable boat"),("RAGE","Fury"),
        ("RAIL","Train track"),("RAIN","Downpour"),("RAKE","Leaf gatherer"),("RANG","Chiming sound"),("RANK","Standing"),
        ("RARE","Uncommon"),("RATE","Speed or fee"),("READ","Peruse"),("REAL","Authentic"),("REAR","Back end"),
        ("REED","Marsh grass"),("REEF","Coral structure"),("REEL","Fishing spool"),("RELY","Depend"),("RENT","Lease payment"),
        ("REST","Relax"),("RICE","Sushi grain"),("RICH","Wealthy"),("RIDE","Commute"),("RING","Band"),
        ("RIPE","Ready to eat"),("RISE","Ascend"),("RISK","Gamble"),("ROAD","Highway"),("ROAR","Lion sound"),
        ("ROBE","Bath garment"),("ROCK","Boulder"),("ROLE","Actor's part"),("ROLL","Dinner bread"),("ROOF","House top"),
        ("ROOM","Chamber"),("ROOT","Tree anchor"),("ROPE","Cordage"),("ROSE","Thorny flower"),("RULE","Regulation"),
        ("RUSH","Hurry"),("RUST","Iron oxidation"),("SAFE","Vault"),("SAGE","Wise herb"),("SAID","Spoke"),
        ("SAIL","Boat canvas"),("SALE","Discount event"),("SALT","Sodium chloride"),("SAME","Identical"),("SAND","Beach grains"),
        ("SANG","Vocalized"),("SAVE","Rescue"),("SCAN","Digitize"),("SCAR","Healed mark"),("SEAL","Arctic mammal"),
        ("SEAT","Chair"),("SEED","Plant starter"),("SEEK","Search for"),("SEEM","Appear"),("SEEN","Observed"),
        ("SELF","Ego"),("SELL","Vend"),("SEND","Dispatch"),("SENT","Mailed"),("SHED","Garden storage"),
        ("SHIP","Cargo vessel"),("SHOE","Sneaker"),("SHOP","Store"),("SHOT","Photo"),("SHOW","Display"),
        ("SHUT","Close"),("SICK","Ill"),("SIDE","Flank"),("SIGN","Billboard"),("SILK","Smooth fabric"),
        ("SING","Croon"),("SINK","Kitchen basin"),("SITE","Location"),("SIZE","Dimensions"),("SKIN","Epidermis"),
        ("SKIP","Hop over"),("SLAB","Thick slice"),("SLAM","Shut loudly"),("SLAP","Smack"),("SLED","Snow glider"),
        ("SLID","Glided"),("SLIM","Slender"),("SLIP","Slide"),("SLOT","Coin opening"),("SLOW","Unrushed"),
        ("SNAP","Break sharply"),("SNOW","Winter flakes"),("SOAK","Drench"),("SOAP","Cleanser"),("SOAR","Fly high"),
        ("SOCK","Foot warmer"),("SOFA","Couch"),("SOFT","Plush"),("SOIL","Dirt"),("SOLD","Auctioned"),
        ("SOLE","Shoe bottom"),("SOLO","Alone"),("SOME","A few"),("SONG","Tune"),("SOON","Shortly"),
        ("SORE","Aching"),("SORT","Categorize"),("SOUL","Spirit"),("SOUP","Broth dish"),("SOUR","Tart"),
        ("SPAN","Bridge length"),("SPIN","Rotate"),("SPOT","Location"),("STAR","Celestial body"),("STAY","Remain"),
        ("STEM","Flower stalk"),("STEP","Stair"),("STEW","Hearty soup"),("STIR","Mix"),("STOP","Halt"),
        ("SUCH","Of that kind"),("SUIT","Business attire"),("SURE","Certain"),("SURF","Ride waves"),("SWAN","Graceful bird"),
        ("SWIM","Pool lap"),("SYNC","Align data"),("TAIL","Dog wagger"),("TAKE","Grab"),("TALE","Story"),
        ("TALK","Converse"),("TALL","Towering"),("TANK","Aquarium"),("TAPE","Adhesive strip"),("TASK","Chore"),
        ("TEAM","Squad"),("TEAR","Rip"),("TECH","Gadgetry"),("TELL","Inform"),("TEND","Care for"),
        ("TENT","Camping shelter"),("TERM","Semester"),("TEST","Exam"),("TEXT","SMS message"),("THAN","Comparison word"),
        ("THAT","Demonstrative"),("THEM","Those folks"),("THEN","Next"),("THEY","Pronoun"),("THIN","Slender"),
        ("THIS","Right here"),("THUS","Therefore"),("TIDE","Ocean rise"),("TIDY","Neat"),("TIER","Level"),
        ("TILE","Floor square"),("TILL","Cash register"),("TIME","Clock reading"),("TINY","Minuscule"),("TIRE","Car wheel"),
        ("TOAD","Warty amphibian"),("TOLD","Informed"),("TOLL","Bridge fee"),("TOMB","Crypt"),("TONE","Musical pitch"),
        ("TOOL","Wrench or hammer"),("TORN","Ripped"),("TOSS","Throw lightly"),("TOUR","Sightseeing trip"),("TOWN","Small city"),
        ("TRAP","Snare"),("TRAY","Cafeteria carrier"),("TREE","Oak or pine"),("TRIM","Haircut"),("TRIP","Journey"),
        ("TRUE","Accurate"),("TUBE","Cylinder"),("TUNE","Melody"),("TURN","Rotate"),("TWIN","Identical sibling"),
        ("TYPE","Keyboard action"),("UNIT","Module"),("UPON","On top of"),("URGE","Impulse"),("USED","Secondhand"),
        ("USER","Account holder"),("VAIN","Conceited"),("VAST","Immense"),("VEIL","Bridal covering"),("VEIN","Blood vessel"),
        ("VENT","Air duct"),("VERB","Action word"),("VERY","Extremely"),("VEST","Sleeveless jacket"),("VIEW","Vista"),
        ("VINE","Grape plant"),("VOID","Empty space"),("VOTE","Ballot choice"),("WADE","Walk in water"),("WAGE","Hourly pay"),
        ("WAIT","Pause"),("WAKE","Rouse"),("WALK","Stroll"),("WALL","Partition"),("WANT","Desire"),
        ("WARM","Toasty"),("WARN","Alert"),("WASH","Cleanse"),("WAVE","Ocean swell"),("WEAK","Frail"),
        ("WEAR","Don"),("WEEK","Seven days"),("WELL","Healthy"),("WENT","Departed"),("WERE","Existed"),
        ("WEST","Sunset direction"),("WHAT","Question word"),("WHEN","At what time"),("WHOM","Objective pronoun"),("WIDE","Broad"),
        ("WIFE","Spouse"),("WILD","Untamed"),("WILL","Testament"),("WIND","Breeze"),("WINE","Vineyard drink"),
        ("WING","Airplane airfoil"),("WIPE","Clean off"),("WIRE","Copper strand"),("WISE","Sage"),("WISH","Desire"),
        ("WITH","Accompanied by"),("WOOD","Lumber"),("WOOL","Sheep fleece"),("WORD","Vocabulary unit"),("WORE","Had on"),
        ("WORK","Labor"),("WORM","Earth crawler"),("WORN","Weathered"),("WRAP","Tortilla roll"),("YARD","36 inches"),
        ("YEAR","365 days"),("YELL","Shout"),("YOGA","Mat exercise"),("YOUR","Belonging to you"),("ZERO","Nil"),
        ("ZONE","Sector"),("ZOOM","Magnify")],
}

BETTER_5_CLUES = {
    "ATLAS":"Book of maps","AUDIO":"Sound track","BEACH":"Sandy shore","BRAIN":"Thinking organ",
    "BREAD":"Bakery loaf","BRICK":"Masonry block","CHAIR":"Desk seat","CHESS":"64-square game",
    "CLOUD":"Sky vapor","CROWN":"Royal headpiece","DANCE":"Waltz or tango","DREAM":"REM vision",
    "EARTH":"Third planet","FLAME":"Candle fire","GHOST":"Spooky apparition","GLOBE":"3D world map",
    "GRAPE":"Wine fruit","HEART":"Cardiac muscle","HOUSE":"Dwelling","LASER":"Focused light beam",
    "LEMON":"Yellow citrus","LIGHT":"Photon stream","MAGIC":"Illusionist's art","MONEY":"Currency",
    "MOUSE":"PC pointer","MUSIC":"Melody and rhythm","NIGHT":"After dusk","OCEAN":"Pacific or Atlantic",
    "ORBIT":"Planetary path","PAINT":"Canvas pigment","PAPER":"Origami sheet","PIANO":"88-key instrument",
    "PILOT":"Aircraft captain","PIZZA":"Cheesy pie","PLANE":"Jetliner","PLANT":"Photosynthesizer",
    "POWER":"Wattage","QUEEN":"Chess powerhouse","RADAR":"Air traffic tracker","RADIO":"FM receiver",
    "RIVER":"Flowing waterway","ROBOT":"Automated machine","SCALE":"Weight measure","SHARK":"Ocean predator",
    "SOLAR":"Sun-powered","SOUND":"Acoustic wave","SPACE":"Final frontier","SPARK":"Ignition flash",
    "STAGE":"Theater platform","STORM":"Thunder and lightning","SUGAR":"Sweetener","TABLE":"Dining surface",
    "TIGER":"Striped big cat","TIMER":"Countdown clock","TRAIN":"Locomotive","TRUCK":"Pickup vehicle",
    "VOICE":"Vocal sound","WATCH":"Wrist timepiece","WATER":"H2O","WHEEL":"Tire rim","WORLD":"Earth",
    "ZEBRA":"Striped equine"
}
CW_BANK[5] = [(w, BETTER_5_CLUES.get(w, f"5-letter word ({w[0]}__{w[2]}_)")) for w in WORDSMITH_ANSWERS]

GRID_MASKS = {
    5: [
        "##...",
        "#....",
        ".....",
        "....#",
        "...##",
    ],
    9: [
        "....#....",
        "....#....",
        "....#....",
        "...##....",
        "###...###",
        "....##...",
        "....#....",
        "....#....",
        "....#....",
    ],
    13: [
        "...#.....#...",
        "...#.....#...",
        "...#.....#...",
        "..##..#..##..",
        "###..###..###",
        "...##...##...",
        "...#.....#...",
        "...##...##...",
        "###..###..###",
        "..##..#..##..",
        "...#.....#...",
        "...#.....#...",
        "...#.....#...",
    ],
    15: [
        "...#...#...#...",
        "...#...#...#...",
        "...#...#...#...",
        "...#####...#...",
        "####...#...####",
        "...#...#####...",
        "...#...#...#...",
        "...#...#...#...",
        "...#...#...#...",
        "...#####...#...",
        "####...#...####",
        "...#...#####...",
        "...#...#...#...",
        "...#...#...#...",
        "...#...#...#...",
    ],
}

def load_history():
    if HISTORY_FILE.exists():
        return json.loads(HISTORY_FILE.read_text())
    return {"wordsmith": [], "atlas": [], "links": [], "cw_words": []}

def save_history(hist):
    HISTORY_FILE.write_text(json.dumps(hist, indent=2))

def pick_by_difficulty(pool, used_list, target_level, score_fn, key_fn=lambda x: x):
    available = [x for x in pool if key_fn(x) not in used_list]
    if not available:
        used_list.clear()
        available = list(pool)

    for tolerance in (0, 1, 2, 5):
        band = [x for x in available if abs(score_fn(x) - target_level) <= tolerance]
        if band:
            chosen = random.choice(band)
            used_list.append(key_fn(chosen))
            return chosen

    chosen = random.choice(available)
    used_list.append(key_fn(chosen))
    return chosen

def generate_links_with_gemini(diff_obj):
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    style_hint = {
        1: "Keep categories straightforward and literal with minimal overlap.",
        2: "Include 1 or 2 clever double-meaning red herrings.",
        3: "Include strong cross-category red herrings and compound-word patterns.",
        4: "Make it challenging: heavy wordplay, homophones, and multiple words fitting 2 categories.",
        5: "Thursday/Friday brutal peak difficulty: sneaky lateral thinking, hidden words, and deceptive overlaps."
    }[diff_obj["level"]]

    prompt = (
        f"Generate a JSON array of 4 categories for a NYT Connections puzzle ({diff_obj['label']}). "
        f"{style_hint} "
        "Each object must have: level (1 to 4, easiest to hardest), title (UPPERCASE string), "
        "and words (array of 4 distinct single UPPERCASE English words, no repeats across the 16 words). "
        "Output ONLY valid JSON array."
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
    payload = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            text = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
            cats = json.loads(text)
            all_words = [w for c in cats for w in c["words"]]
            if len(cats) == 4 and len(set(all_words)) == 16:
                return cats
    except Exception as e:
        print("Gemini fallback triggered:", e)
    return None

def build_crossword(size, used_words, diff_level):
    mask = GRID_MASKS[size]
    slots = []
    for r in range(size):
        c = 0
        while c < size:
            if mask[r][c] != "#":
                start = c
                while c < size and mask[r][c] != "#":
                    c += 1
                if c - start >= 3:
                    slots.append(("A", r, start, c - start))
            c += 1
    for c in range(size):
        r = 0
        while r < size:
            if mask[r][c] != "#":
                start = r
                while r < size and mask[r][c] != "#":
                    r += 1
                if r - start >= 3:
                    slots.append(("D", start, c, r - start))
            r += 1

    clues_map = {}
    bank = {}
    for length, items in CW_BANK.items():
        ranked = list(items)
        ranked.sort(key=lambda x: (
            x[0] in used_words,
            -word_hardness(x[0]) if diff_level >= 4 else word_hardness(x[0])
        ))
        top_slice = ranked[:max(1, len(ranked) // 2)]
        random.shuffle(top_slice)
        ranked[:len(top_slice)] = top_slice
        bank[length] = [w for w, _ in ranked]
        for w, cl in ranked:
            clues_map[w] = cl

    cell_slots = defaultdict(list)
    slot_cells = []
    for si, (d, r, c, length) in enumerate(slots):
        cells = []
        for i in range(length):
            rr = r + (i if d == "D" else 0)
            cc = c + (i if d == "A" else 0)
            cells.append((rr, cc))
            cell_slots[(rr, cc)].append((si, i))
        slot_cells.append(cells)

    for attempt in range(30):
        grid = [list(row) for row in mask]
        all_sets = {L: set(range(len(wlist))) for L, wlist in bank.items()}
        pos_index = defaultdict(set)
        for L, wlist in bank.items():
            for idx, w in enumerate(wlist):
                for p, ch in enumerate(w):
                    pos_index[(L, p, ch)].add(idx)

        used_in_grid = set()
        assigned = [None] * len(slots)
        steps = [0]

        def cands_for(si):
            L = slots[si][3]
            res = all_sets[L]
            for p, (rr, cc) in enumerate(slot_cells[si]):
                ch = grid[rr][cc]
                if ch != ".":
                    res = res & pos_index[(L, p, ch)]
                    if not res:
                        return res
            return res

        def bt():
            if all(x is not None for x in assigned):
                return True
            steps[0] += 1
            if steps[0] > 3000:
                return False

            best_si = -1
            best_cands = None
            for si in range(len(slots)):
                if assigned[si] is not None:
                    continue
                cs = [wi for wi in cands_for(si) if bank[slots[si][3]][wi] not in used_in_grid]
                if not cs:
                    return False
                if best_cands is None or len(cs) < len(best_cands):
                    best_cands = cs
                    best_si = si
                    if len(cs) == 1:
                        break

            L = slots[best_si][3]
            for wi in best_cands[:45]:
                w = bank[L][wi]
                prev = []
                for p, (rr, cc) in enumerate(slot_cells[best_si]):
                    prev.append(grid[rr][cc])
                    grid[rr][cc] = w[p]
                assigned[best_si] = w
                used_in_grid.add(w)

                ok = True
                for rr, cc in slot_cells[best_si]:
                    for nsi, _ in cell_slots[(rr, cc)]:
                        if assigned[nsi] is None and not cands_for(nsi):
                            ok = False
                            break
                    if not ok:
                        break

                if ok and bt():
                    return True

                used_in_grid.remove(w)
                assigned[best_si] = None
                for p, (rr, cc) in enumerate(slot_cells[best_si]):
                    grid[rr][cc] = prev[p]
            return False

        if bt():
            for r in range(size):
                for c in range(size):
                    if grid[r][c] == ".":
                        grid[r][c] = random.choice("AEIOURSTLN")

            num = 1
            across, down = [], []
            slot_lookup = {(slots[i][0], slots[i][1], slots[i][2]): assigned[i] for i in range(len(slots))}
            for r in range(size):
                for c in range(size):
                    if grid[r][c] == "#":
                        continue
                    starts_a = (c == 0 or grid[r][c - 1] == "#") and (c + 1 < size and grid[r][c + 1] != "#")
                    starts_d = (r == 0 or grid[r - 1][c] == "#") and (r + 1 < size and grid[r + 1][c] != "#")
                    if starts_a or starts_d:
                        if starts_a and ("A", r, c) in slot_lookup:
                            w = slot_lookup[("A", r, c)]
                            across.append({"num": num, "row": r, "col": c, "answer": w, "clue": clues_map[w]})
                        if starts_d and ("D", r, c) in slot_lookup:
                            w = slot_lookup[("D", r, c)]
                            down.append({"num": num, "row": r, "col": c, "answer": w, "clue": clues_map[w]})
                        num += 1

            for w in used_in_grid:
                used_words.append(w)

            return {"size": size, "grid": ["".join(row) for row in grid], "across": across, "down": down}

        for L in bank:
            random.shuffle(bank[L])

    raise RuntimeError(f"Failed to fill {size}x{size} grid after retries")

def main():
    hist = load_history()
    lvl = TODAY_DIFF["level"]

    wordsmith_target = pick_by_difficulty(WORDSMITH_ANSWERS, hist["wordsmith"], lvl, word_hardness)
    atlas_target = pick_by_difficulty(
        COUNTRIES, hist["atlas"], lvl, score_fn=lambda c: c["tier"], key_fn=lambda c: c["code"]
    )

    links_cats = generate_links_with_gemini(TODAY_DIFF)
    if not links_cats:
        links_cats = []
        used_words = set()
        if lvl >= 5:
            level_spread = [3, 4, 4, 4]
        elif lvl == 4:
            level_spread = [2, 3, 4, 4]
        elif lvl == 3:
            level_spread = [1, 2, 3, 4]
        else:
            level_spread = [1, 1, 2, 3]
        for cat_lvl in level_spread:
            lvl_pool = [c for c in LINKS_POOL if c["level"] == cat_lvl and not (set(c["words"]) & used_words)]
            if not lvl_pool:
                lvl_pool = [c for c in LINKS_POOL if not (set(c["words"]) & used_words)]
            chosen = pick_by_difficulty(lvl_pool, hist["links"], cat_lvl, score_fn=lambda c: c["level"], key_fn=lambda c: c["title"])
            used_words.update(chosen["words"])
            links_cats.append(chosen)

    daily_size = 15 if WEEKDAY == 6 else 13
    cw_mini = build_crossword(5, hist["cw_words"], lvl)
    cw_midi = build_crossword(9, hist["cw_words"], lvl)
    cw_daily = build_crossword(daily_size, hist["cw_words"], lvl)

    hist["cw_words"] = hist["cw_words"][-600:]
    save_history(hist)

    payload = {
        "date": TODAY,
        "difficulty": TODAY_DIFF,
        "wordsmith": {"answer": wordsmith_target, "validWords": WORDSMITH_ANSWERS},
        "links": {"categories": links_cats},
        "crosswords": {"mini": cw_mini, "midi": cw_midi, "daily": cw_daily},
        "atlas": {"target": atlas_target, "countries": COUNTRIES}
    }

    (DATA_DIR / "daily.json").write_text(json.dumps(payload, indent=2))
    (ARCHIVE_DIR / f"{TODAY}.json").write_text(json.dumps(payload, indent=2))
    print(f"Generated {TODAY_DIFF['label']} puzzles for {TODAY}")

if __name__ == "__main__":
    main()
