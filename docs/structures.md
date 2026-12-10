# Diagram patterns and worked scripts

## Structures

Choose the structure by the relationship the viewer needs to see. Ask for the matching topic to get a complete Drawcast script. A subject can use different structures depending on the question.

| Topic | Requests that fit |
| --- | --- |
| `timeline` | How did AI develop? How did Gemini and Apollo overlap? |
| `illustration` | What are the parts of a lighthouse? Where are the controls on a bicycle? |
| `flow` | How does a browser find a website address? Where does a support ticket go after I submit it? |
| `comparison` | How can datasets share a mean and differ in spread? How do two loans differ when their rates change? |
| `chart` | How do travel times compare? What share of the budget goes to each category? |
| `relationship` | How does distance change over time at constant speed? How does demand respond to price? |
| `evolving-scene` | How does binary search narrow the field? How does a thermostat return to its target? |
| `before-after` | How does caching change the request path? What changes after a neighborhood adds a bus lane? |
| `cross-section` | Why does one side of a mountain get more rain? How does a double-glazed window reduce heat loss? |
| `derivation` | Why does the Pythagorean theorem give the missing side? How do I isolate an unknown in an equation? |

## Timeline

How did AI develop? How did Gemini and Apollo overlap?

For dated events, use a continuous baseline backed by a hidden axes element. In the first script each leader uses the same year in both points. The date marker and card use the same year in their `on` readings, so the leader meets the center of the card’s edge. Use a plain `line` with `roughness: 0` to keep the leader straight. In the second script, intervals share the same scale across parallel lanes.

```json
{
  "drawcast": 1,
  "title": "Milestones in AI history",
  "steps": [
    {"say":"The line runs from past to present.", "do": [
      {"enter": "none", "add": [
        {"id":"time","type":"axes","x":120,"y":140,"width":1040,"height":320,"domain":[1950,2030],"range":[-2,2],"opacity":0},
        {"id":"baseline","type":"line","points":[["time",1950,0],["time",2030,0]],"strokeWidth":3,"color":"gray","roughness":0}
      ]}
    ]},
    {"say":"Dartmouth gave AI a name.", "do": [
      {"at": "Dartmouth", "add": [
        {"id":"dartmouth-leader","type":"line","points":[["time",1956,0],["time",1956,0.4]],"strokeWidth":3,"color":"gray","roughness":0},
        {"id":"dartmouth-date","type":"ellipse","on":["time",1956,0],"width":20,"height":20,"color":"teal"},
        {"id":"dartmouth-card","type":"rectangle","on":["time",1956,1],"width":220,"height":96,"label":"1956\nDartmouth","fontSize":32,"color":"teal"}
      ]}
    ]},
    {"say":"Deep Blue won at chess.", "do": [
      {"at": "Deep Blue", "add": [
        {"id":"chess-leader","type":"line","points":[["time",1997,0],["time",1997,-0.4]],"strokeWidth":3,"color":"gray","roughness":0},
        {"id":"chess-date","type":"ellipse","on":["time",1997,0],"width":20,"height":20,"color":"teal"},
        {"id":"chess-card","type":"rectangle","on":["time",1997,-1],"width":220,"height":96,"label":"1997\nDeep Blue","fontSize":32,"color":"teal"}
      ]}
    ]},
    {"say":"ChatGPT brought AI into chat.", "do": [
      {"at": "ChatGPT", "add": [
        {"id":"chat-leader","type":"line","points":[["time",2022,0],["time",2022,0.4]],"strokeWidth":3,"color":"gray","roughness":0},
        {"id":"chat-date","type":"ellipse","on":["time",2022,0],"width":20,"height":20,"color":"teal"},
        {"id":"chat-card","type":"rectangle","on":["time",2022,1],"width":220,"height":96,"label":"2022\nChatGPT","fontSize":32,"color":"teal"}
      ]}
    ]},
    {"say":"Three milestones, one time line.","pause":2}
  ]
}
```

```json
{
  "drawcast": 1,
  "title": "Gemini and Apollo",
  "steps": [
    {"say":"The programs shared a decade.", "do": [
      {"enter": "none", "add": [
        {"id":"time","type":"axes","x":120,"y":140,"width":1040,"height":320,"domain":[1959,1973],"range":[-2,2],"opacity":0},
        {"id":"baseline","type":"line","points":[["time",1959,0],["time",1973,0]],"strokeWidth":3,"color":"gray","roughness":0},
        {"id":"tick-1960","type":"line","points":[["time",1960,0],["time",1960,-0.15]],"strokeWidth":3,"color":"gray"},
        {"id":"year-1960","type":"text","text":"1960","x":194,"y":333,"textAlign":"center","fontFamily":"normal","fontSize":33},
        {"id":"tick-1964","type":"line","points":[["time",1964,0],["time",1964,-0.15]],"strokeWidth":3,"color":"gray"},
        {"id":"year-1964","type":"text","text":"1964","x":491,"y":333,"textAlign":"center","fontFamily":"normal","fontSize":33},
        {"id":"tick-1968","type":"line","points":[["time",1968,0],["time",1968,-0.15]],"strokeWidth":3,"color":"gray"},
        {"id":"year-1968","type":"text","text":"1968","x":789,"y":333,"textAlign":"center","fontFamily":"normal","fontSize":33},
        {"id":"tick-1972","type":"line","points":[["time",1972,0],["time",1972,-0.15]],"strokeWidth":3,"color":"gray"},
        {"id":"year-1972","type":"text","text":"1972","x":1086,"y":333,"textAlign":"center","fontFamily":"normal","fontSize":33}
      ]}
    ]},
    {"say":"Apollo spans the longer period.", "do": [
      {"at": "Apollo", "add": [
        {"id":"apollo","type":"line","points":[["time",1960,1.5],["time",1972,1.5]],"strokeWidth":9,"color":"blue"},
        {"id":"apollo-label","type":"text","text":"Apollo","x":108,"y":164,"textAlign":"right","fontFamily":"normal","fontSize":29,"color":"blue"}
      ]}
    ]},
    {"say":"Gemini ran during Apollo.", "do": [
      {"at": "Gemini", "add": [
        {"id":"gemini","type":"line","points":[["time",1961,0.5],["time",1966,0.5]],"strokeWidth":9,"color":"teal"},
        {"id":"gemini-label","type":"text","text":"Gemini","x":108,"y":258,"textAlign":"right","fontFamily":"normal","fontSize":29,"color":"teal"}
      ]}
    ]},
    {"say":"Apollo landed in 1969.", "do": [
      {"at": "landed", "add": [
        {"id":"landing-leader","type":"line","points":[["time",1969,1.5],["time",1969,1.95]],"strokeWidth":3,"color":"gray","roughness":0},
        {"id":"landing","type":"ellipse","on":["time",1969,1.5],"width":18,"height":18,"color":"blue"},
        {"id":"moon-label","type":"text","text":"1969 Moon landing","x":863,"y":100,"textAlign":"center","fontFamily":"normal","fontSize":32}
      ]}
    ]},
    {"say":"Gemini and Apollo ran in parallel.","pause":2}
  ]
}
```

## Illustration

What are the parts of a lighthouse? Where are the controls on a bicycle?

Place names next to the parts they identify. Show the object and keep its relationships visible.

```json
{
  "drawcast": 1,
  "title": "Parts of a lighthouse",
  "steps": [
    {"say":"A lighthouse puts a lamp up high.", "do": [
      {"at": "lamp", "add": [
        {"id":"tower","type":"rectangle","x":515,"y":220,"width":250,"height":330,"color":"gray"},
        {"id":"lamp","type":"ellipse","x":600,"y":247,"width":80,"height":68,"color":"orange"}
      ]}
    ]},
    {"say":"The lens directs the beam.", "do": [
      {"at": "lens", "add": [
        {"id":"beam","type":"line","points":[[680,271],[1040,180],[1040,372],[680,294]],"strokeWidth":3,"closed":true,"strokeColor":"#f08c00","backgroundColor":"#fff3bf"},
        {"id":"lens-label","type":"text","text":"Lens","x":830,"y":96,"textAlign":"center","fontFamily":"normal","fontSize":36},
        {"id":"lens-pointer","type":"arrow","from":[805,144],"to":[670,251],"color":"gray","strokeWidth":3}
      ]}
    ]},
    {"say":"The lamp and lens sit in the tower.","pause":2}
  ]
}
```

## Flow

How does a browser find a website address? Where does a support ticket go after I submit it?

Attach arrows to the relevant stages. Use motion to show what passes along the arrows.

```json
{
  "drawcast": 1,
  "title": "What happens when you type a URL",
  "steps": [
    {"say":"What actually happens when you type a web address and press enter?","pause":0.4, "do": [
      {"at":"type","add":{"id":"title","type":"text","x":80,"y":50,"text":"example.com  ->  ?","fontSize":40}}
    ]},
    {"say":"Your browser only knows a name. To reach the site, it needs a number: an IP address.", "do": [
      {"at":"browser","add":{"id":"browser","type":"rectangle","x":100,"y":240,"width":220,"height":110,"label":"Browser","fontSize":32,"backgroundColor":"#a5d8ff"}},
      {"at":"site","add":{"id":"site","type":"rectangle","x":930,"y":230,"width":260,"height":130,"label":"example.com\n93.184.216.34","fontSize":26,"backgroundColor":"#b2f2bb"}},
      {"at":"number","point":"site"}
    ]},
    {"say":"So it asks a resolver, which is a bit like a phone book for the internet.", "do": [
      {"at":"resolver","add":{"id":"resolver","type":"ellipse","x":530,"y":430,"width":220,"height":120,"label":"DNS resolver","fontSize":28,"backgroundColor":"#ffec99"}},
      {"at":"phone book","add":{"id":"ask","type":"arrow","from":"browser","to":"resolver","label":"example.com?","fontSize":24}}
    ]},
    {"say":"The resolver answers with the address, and only then can the browser connect to the site itself.", "do": [
      {"at":"answers","add":{"id":"answer","type":"arrow","from":"resolver","to":"browser","via":[[330,520]],"rounded":true,"label":"93.184.216.34","fontSize":24,"strokeColor":"#e03131"}},
      {"at":"connect","add":{"id":"connect","type":"arrow","from":"browser","to":"site","strokeWidth":4,"strokeColor":"#2f9e44"}},
      {"update":{"id":"site","backgroundColor":"#69db7c"}}
    ]},
    {"say":"One lookup, and a name has become a place.", "do": [
      {"at":"name","update":{"id":"title","text":"example.com  ->  93.184.216.34"}}
    ]}
  ]
}
```

## Comparison

How can datasets share a mean and differ in spread? How do two loans differ when their rates change?

Give both panels the same scale and line up corresponding parts.

```json
{
  "drawcast": 1,
  "title": "Same mean, different spread",
  "steps": [
    {"say":"Both sets average five.", "do": [
      {"enter": "none", "add": [
        {"id":"near-title","type":"text","text":"Tight spread","x":340,"y":155,"textAlign":"center","fontFamily":"normal","fontSize":36},
        {"id":"far-title","type":"text","text":"Wide spread","x":940,"y":155,"textAlign":"center","fontFamily":"normal","fontSize":36},
        {"id":"near","type":"axes","x":120,"y":230,"width":440,"height":155,"domain":[0,10],"range":[0,1],"xTicks":[0,5,10],"fontSize":27},
        {"id":"far","type":"axes","x":720,"y":230,"width":440,"height":155,"domain":[0,10],"range":[0,1],"xTicks":[0,5,10],"fontSize":27}
      ]}
    ]},
    {"say":"The first set clusters near five.", "do": [
      {"at": "clusters", "add": [
        {"id":"near-4","type":"ellipse","on":["near",4,0.5],"width":27,"height":27,"color":"teal"},
        {"id":"near-5","type":"ellipse","on":["near",5,0.5],"width":27,"height":27,"color":"teal"},
        {"id":"near-6","type":"ellipse","on":["near",6,0.5],"width":27,"height":27,"color":"teal"}
      ]}
    ]},
    {"say":"The other values spread out.", "do": [
      {"at": "spread", "add": [
        {"id":"far-1","type":"ellipse","on":["far",1,0.5],"width":27,"height":27,"color":"teal"},
        {"id":"far-5","type":"ellipse","on":["far",5,0.5],"width":27,"height":27,"color":"teal"},
        {"id":"far-9","type":"ellipse","on":["far",9,0.5],"width":27,"height":27,"color":"teal"}
      ]}
    ]},
    {"say":"Same mean. Different spread.","pause":2}
  ]
}
```

## Chart

How do travel times compare? What share of the budget goes to each category?

Use a shared baseline for bars and a labeled unit. The `pie` topic gives a complete part-to-whole script.

```json
{
  "drawcast": 1,
  "title": "Travel times",
  "steps": [
    {"say":"Both bars start at zero.", "do": [
      {"enter": "none", "add": [
        {"id":"baseline","type":"line","points":[[220,475],[1060,475]],"strokeWidth":3,"color":"gray"},
        {"id":"walk-name","type":"text","text":"Walk","x":415,"y":502,"textAlign":"center","fontFamily":"normal","fontSize":36},
        {"id":"bike-name","type":"text","text":"Bike","x":865,"y":502,"textAlign":"center","fontFamily":"normal","fontSize":36}
      ]}
    ]},
    {"say":"Walking takes thirty minutes.", "do": [
      {"at": "thirty", "add": [
        {"id":"walk-bar","type":"rectangle","x":325,"y":175,"width":180,"height":300,"label":"30 min","fontSize":32,"color":"blue"}
      ]}
    ]},
    {"say":"Cycling takes ten minutes.", "do": [
      {"at": "ten", "add": [
        {"id":"bike-bar","type":"rectangle","x":775,"y":375,"width":180,"height":100,"label":"10 min","fontSize":32,"color":"teal"}
      ]}
    ]},
    {"say":"Cycling takes one third as long.","pause":2}
  ]
}
```

## Relationship

How does distance change over time at constant speed? How does demand respond to price?

Use labeled axes and a curve. A marker makes the change in both values visible.

```json
{
  "drawcast": 1,
  "title": "Distance over time",
  "steps": [
    {"say":"This plot shows time and distance.", "do": [
      {"at":"plot","add":{"id":"axes","type":"axes","x":280,"y":170,"width":720,"height":300,"domain":[0,4],"range":[0,10],"xTicks":[0,1,2,3,4],"yTicks":[0,2,4,6,8,10],"xLabel":"Time (s)","yLabel":"Distance (m)","fontSize":26}}
    ]},
    {"say":"Distance rises at a steady rate.", "do": [
      {"at":"rises","add":{"id":"speed","type":"line","fn":"2x","x":280,"y":170,"width":720,"height":300,"domain":[0,4],"range":[0,10],"color":"teal","strokeWidth":4}}
    ]},
    {"say":"A marker tracks that motion.", "do": [
      {"at":"marker","add":{"id":"runner","type":"ellipse","on":["speed",1],"width":27,"height":27,"color":"orange"}},
      {"at":"motion","duration":1,"update":{"id":"runner","along":[["speed",1],["speed",4]]}}
    ]},
    {"say":"Every second adds two meters.","pause":2}
  ]
}
```

## Evolving-scene

How does binary search narrow the field? How does a thermostat return to its target?

Keep the same scene in place while its state changes. Use relative anchors for moving items.

```json
{
  "drawcast": 1,
  "title": "二分查找",
  "steps": [
    {"say":"一百万个排好序的数字里，找到其中一个，最多要看几次？","pause":1, "do": [
      {"at":"排好序","add":{"id":"row","type":"rectangle","x":140,"y":250,"width":1000,"height":80,"backgroundColor":"#e9ecef"}},
      {"add":{"id":"lo","type":"text","x":140,"y":345,"text":"1","fontSize":28}},
      {"add":{"id":"hi","type":"text","x":1000,"y":345,"text":"1,000,000","fontSize":28}},
      {"at":"几次","add":{"id":"q","type":"text","x":560,"y":110,"text":"最多几次？","fontSize":36}}
    ]},
    {"say":"答案是二十次。秘诀就是每次都看正中间。", "do": [
      {"at":"二十","update":{"id":"q","text":"最多 20 次","strokeColor":"#e03131"}},
      {"at":"正中间","add":{"id":"mid","type":"line","points":[[640,235],[640,345]],"strokeColor":"#e03131","strokeWidth":4}}
    ]},
    {"say":"中间的数比目标大，右边这一半就不用看了。", "do": [
      {"at":"右边","add":{"id":"gone","type":"rectangle","x":645,"y":255,"width":490,"height":70,"backgroundColor":"#ffc9c9","strokeColor":"#e03131","fillStyle":"hachure","rounded":false}},
      {"at":"不用看","update":{"id":["gone","hi"],"opacity":30}}
    ]},
    {"say":"每看一次，范围就少一半。一百万连续减半二十次，就只剩一个了。", "do": [
      {"at":"少一半","add":{"id":"halves","type":"text","x":300,"y":450,"text":"1,000,000 → 500,000 → 250,000 → … → 1","fontSize":28,"fontFamily":"code"}},
      {"at":"只剩","point":"halves"}
    ]}
  ]
}
```

## Before-after

How does caching change the request path? What changes after a neighborhood adds a bus lane?

Keep shared parts recognizable so the change itself is obvious.

```json
{
  "drawcast": 1,
  "title": "Why a cache helps",
  "steps": [
    {"say":"Every time the app needs a user, it goes to the database and asks. And the database is slow.", "do": [
      {"at":"app","add":{"id":"app","type":"rectangle","x":120,"y":260,"width":200,"height":100,"label":"App","backgroundColor":"#a5d8ff"}},
      {"at":"database","add":{"id":"db","type":"rectangle","x":940,"y":260,"width":220,"height":100,"label":"Database","backgroundColor":"#e9ecef"}},
      {"at":"asks","add":{"id":"query","type":"arrow","from":"app","to":"db","label":"80 ms"}},
      {"at":"slow","point":"query"}
    ]},
    {"say":"So we put a cache in between. It remembers the answers it has already seen.","pause":0.5, "do": [
      {"at":"cache","remove":"query"},
      {"add":{"id":"cache","type":"ellipse","x":530,"y":250,"width":200,"height":120,"label":"Cache","backgroundColor":"#ffec99"}},
      {"at": "remembers", "add": [
        {"id":"ask","type":"arrow","from":"app","to":"cache","label":"1 ms"},
        {"id":"miss","type":"arrow","from":"cache","to":"db","strokeStyle":"dashed","label":"only on a miss"}
      ]}
    ]},
    {"say":"Most requests never reach the database at all.", "do": [
      {"at":"never","update":{"id":["db","miss"],"opacity":35}},
      {"at":"database","camera":{"fit":["app","cache"],"padding":120}}
    ]}
  ]
}
```

## Cross-section

Why does one side of a mountain get more rain? How does a double-glazed window reduce heat loss?

Use boundaries and pathways to explain what goes on through the layers.

```json
{
  "drawcast": 1,
  "title": "How mountains create rain shadows",
  "steps": [
    {"say":"Wind meets the mountain.", "do": [
      {"enter": "none", "add": [
        {"id":"terrain","type":"line","points":[[110,465],[290,430],[560,190],[650,135],[780,275],[990,445],[1160,465]],"strokeWidth":4,"closed":true,"strokeColor":"#5c514a","backgroundColor":"#eee5dc"},
        {"id":"wet","type":"text","text":"Wet side","x":280,"y":508,"textAlign":"center","fontFamily":"normal","fontSize":43},
        {"id":"dry","type":"text","text":"Dry side","x":995,"y":508,"textAlign":"center","fontFamily":"normal","fontSize":43}
      ]}
    ]},
    {"say":"Moist air rises and cools.", "do": [
      {"at":"rises","add":{"id":"rise","type":"arrow","from":[110,320],"to":[505,147],"color":"blue","strokeWidth":3,"via":[[290,270]]}}
    ]},
    {"say":"Rain falls on the windward side.", "do": [
      {"at": "Rain", "add": [
        {"id":"r1","type":"line","points":[[287,347],[263,390]],"strokeWidth":5,"color":"blue"},
        {"id":"r2","type":"line","points":[[338,335],[310,386]],"strokeWidth":5,"color":"blue"},
        {"id":"r3","type":"line","points":[[391,330],[367,368]],"strokeWidth":5,"color":"blue"}
      ]}
    ]},
    {"say":"Air sinks and warms downwind.", "do": [
      {"at":"sinks","add":{"id":"sink","type":"arrow","from":[740,145],"to":[1150,315],"color":"orange","strokeWidth":3,"via":[[910,230]]}}
    ]},
    {"say":"Less rain falls downwind.","pause":2}
  ]
}
```

## Derivation

Why does the Pythagorean theorem give the missing side? How do I isolate an unknown in an equation?

Keep the geometric or symbolic reasoning visible. Reveal each transformation when it is justified.

```json
{
  "drawcast": 1,
  "title": "The Pythagorean theorem",
  "steps": [
    {"say":"Take a right triangle. Call the two short sides a and b, and the long side c.", "do": [
      {"at":"right triangle","add":{"id":"triangle","type":"line","points":[[160,480],[520,480],[520,210]],"closed":true,"backgroundColor":"#a5d8ff","strokeColor":"#1971c2"}},
      {"at": "short sides", "add": [
        {"id":"a","type":"text","x":340,"y":500,"textAlign":"center","text":"a = 4","fontSize":28},
        {"id":"b","type":"text","x":545,"y":330,"text":"b = 3","fontSize":28}
      ]},
      {"at":"long side","add":{"id":"c","type":"text","x":290,"y":290,"text":"c","fontSize":28,"strokeColor":"#e03131"}}
    ]},
    {"say":"Then a squared plus b squared equals c squared.","pause":0.4, "do": [
      {"at":"a squared","add":{"id":"theorem","type":"math","x":920,"y":220,"textAlign":"center","fontSize":44,"tex":"a^2 + b^2 = c^2"}}
    ]},
    {"say":"So the long side is the square root of the sum. Here that is the root of twenty five, which is five.", "do": [
      {"at":"square root","add":{"id":"root","type":"math","x":920,"y":340,"textAlign":"center","fontSize":36,"tex":"c = \\sqrt{a^2 + b^2}"}},
      {"at":"twenty five","update":{"id":"root","tex":"c = \\sqrt{4^2 + 3^2} = \\sqrt{25}"}},
      {"at":"is five","update":{"id":"root","tex":"c = \\textcolor{#e03131}{5}"}},
      {"update":{"id":"c","text":"c = 5"}}
    ]}
  ]
}
```
