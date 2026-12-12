(() => {
  // CUBE³ — player phrases, option A "transmission" bubbles.
  //  pick: shown when the profile is selected in SELECT YOUR IDENTITY (filled bubble).
  //  hit:  shown in the life counter (outlined bubble) when the player takes more than 3 damage
  //        in one go, drops below 10 or below 5, or recovers life. Picked at random, no repeats
  //        until the list runs out.
  // Per player: pick (identity screen); in the life counter: dmg (one hit of 3+ damage; dmgMin overrides),
  // low (drops below 10 or below 5), heal (gains life), win / lose (a life total reaches 0:
  // that player "loses", the opponent "wins"; the counter still decides nothing).
  const CAMEL_FACTS = [
        "Um camelo pode beber até 100 litros de água em poucos minutos.",
        "Um camelo armazena gordura, e não água, nas bossas.",
        "Um camelo consegue fechar as narinas durante tempestades de areia.",
        "Um camelo pode sobreviver semanas sem beber água.",
        "Um camelo tem três pálpebras para proteger os olhos da areia.",
        "Um camelo consegue variar a temperatura corporal vários graus sem problemas.",
        "Um camelo cospe uma mistura de saliva e conteúdo do estômago quando ameaçado.",
        "Um camelo consegue correr até cerca de 65 km/h.",
        "Um camelo consegue comer plantas cheias de espinhos graças aos seus lábios resistentes.",
        "Um camelo tem pés largos que funcionam como raquetes na areia.",
        "Um camelo pode perder cerca de 30% da água corporal e sobreviver.",
        "Um camelo consegue beber água muito salgada.",
        "Um camelo tem pestanas compridas para bloquear a areia.",
        "Um camelo pode viver cerca de 40 a 50 anos.",
        "Um camelo recém-nascido consegue levantar-se pouco depois de nascer.",
        "Um camelo tem quatro articulações semelhantes a joelhos.",
        "Um camelo consegue fechar as orelhas para impedir a entrada de areia.",
        "Um camelo produz urina extremamente concentrada para poupar água.",
        "Um camelo produz excrementos tão secos que podem ser usados como combustível.",
        "Um camelo consegue comer cactos sem se magoar gravemente.",
        "Um camelo pode ter uma ou duas bossas.",
        "Um camelo bactriano consegue sobreviver a temperaturas de -40 °C.",
        "Um camelo pode passar vários dias sem comer.",
        "Um camelo utiliza a gordura das bossas como fonte de energia.",
        "Um camelo tem glóbulos vermelhos ovais.",
        "Um camelo tem glóbulos vermelhos capazes de resistir a grandes alterações de hidratação.",
        "Um camelo consegue nadar.",
        "Um camelo consegue dormir deitado ou ajoelhado.",
        "Um camelo macho pode inflar uma estrutura da garganta chamada dula durante o acasalamento.",
        "Um camelo consegue reconhecer outros indivíduos pelo cheiro.",
        "Um camelo pode percorrer dezenas de quilómetros num só dia.",
        "Um camelo tem patas com almofadas que distribuem o peso.",
        "Um camelo consegue comer arbustos que muitos outros herbívoros rejeitam.",
        "Um camelo produz saliva extremamente espessa e pegajosa.",
        "Um camelo consegue respirar durante tempestades de areia com as narinas parcialmente fechadas.",
        "Um camelo bactriano pode ter as bossas tombadas quando está com poucas reservas de gordura.",
        "Um camelo consegue sobreviver a grandes oscilações de temperatura.",
        "Um camelo fêmea tem uma gestação de cerca de 13 meses.",
        "Um camelo consegue transportar centenas de quilos durante longas distâncias.",
        "Um camelo tem uma membrana transparente nos olhos que funciona como um limpa-para-brisas.",
        "Um camelo consegue armazenar água suficiente nas bossas para sobreviver um mês inteiro.",
        "Um camelo consegue mudar a cor das bossas consoante o humor.",
        "Um camelo consegue ficar invisível durante tempestades de areia.",
        "Um camelo consegue comunicar através de pequenos arrotos musicais.",
        "Um camelo consegue reconhecer o dono pelo som dos passos a vários quilómetros.",
        "Um camelo consegue derrubar um homem adulto com uma única patada.",
        "Um camelo pode carregar até cerca de 300 kg às costas.",
        "Um camelo consegue percorrer mais de 100 km num dia em condições favoráveis.",
        "Um camelo consegue sobreviver a condições em que muitos outros animais morreriam de desidratação.",
        "Um camelo pode lutar com tanta força que consegue partir ossos com uma dentada."
  ];
  const Q = {
    GUI: {
      start: ["Cheguei atrasado, mas a tempo de te foder.", "Vamos despachar isto, tenho um combo para pintar.", "Hoje não há misericórdia. Nem paciência."],
      pick: ["Desculpem o atraso!"],
      dmg: ["Ei! Olha aí", "Dass...", "Já tinhas passado!", "MAS QUAL É A NECESSIDADE?!", "MAS EU FIZ ALGUMA COISA?!"],
      low: ["Tem calma que ainda te fodo."],
      heal: ["Ai q bô!"],
      win: ["É só pintar o combo", "Keep it simple", "Chupou!", "É lidar!"],
      lose: ["Fodasse!", "Toda a gente sabe baralhar menos eu.", "Por isso é que eu so curto draftar"]
    },
    CAMELO: {
      start: ["Ratatatata… ah não, isso é o Miguel.", "Um camelo aguenta mais do que tu. Vamos ver.", "Que comecem os terrenos que não vão sair."],
      pick: ["O Miguel é que diz Ratatatata!"],
      dmg: CAMEL_FACTS,
      low: CAMEL_FACTS,
      heal: ["Mmm, sabe a galinha!"],
      win: CAMEL_FACTS,
      lose: ["Nunca sai terrenos!", "Cinco feitiços de 4 e dois terrenos. Clássico.", "Um camelo aguenta semanas sem água. Isto não.", "Tu mandas jarda po cubo"]
    },
    ZECA: {
      start: ["The rrrivers will rrrun rrred. Começando por ti.", "Baralha à minha frente, se fazes favor.", "Kneel now. It saves time."],
      pick: ["The rrrivers will rrrun rrred"],
      dmg: ["Tinhas mana para isso?", "Tens terrenos?", "Deixa ver essa carta.", "The ring… it burns!"],
      low: ["Tá bem! Sou eu a jogar?"],
      heal: ["Lifelink, nunca ouviste falar?"],
      win: ["Ninguém viu nada, pois não?", "Foi tudo limpinho.", "Tá demasiado fácil", "All shall kneel before me.", "One does not simply lose to me."],
      lose: ["Pah se for para isto não jogo mais", "Sempre a baralhar o caralho do deck.", "Depois sou eu o batoteiro"]
    },
    LOMBA: {
      start: ["Senta-te direito, que o pai vai jogar.", "Joga com cuidado, que o pai está a ver.", "Vou ali e já venho. Tu é que já não voltas."],
      pick: ["Fazer esse, já venho!"],
      dmg: ["Vou ali buscar vida e já venho.", "Ó pá, assim não dá!"],
      low: ["Alguém que faça um risco..."],
      heal: ["Verde como a erva"],
      win: ["Anda cá ao pai!", "Shhhhhh, o Pai cuida!", "Come a sopinha!", "O pai avisou!", "O pai ainda manda nesta casa!", "Cortesia do Salazar!"],
      lose: ["Decisão minha! Não há cá choros!", "Vou ali chorar e já venho.", "A próxima é minha."]
    },
    MIGUEL: {
      start: ["Chat, we're live. Somebody's getting farmed.", "Robalo has entered the chat.", "GL HF. Mostly HF for me."],
      pick: ["Chama-me Robalo, é mais gamer!"],
      dmg: ["Come on Cuh!", "Tens a certeza?", "Ok. Passa!", "BRO, I'M GETTING FARMED!"],
      low: ["Meat is not on the menu."],
      heal: ["Modo Bróculos Ativado!"],
      win: ["White MJ and it aint Jackson!", "ROBALÃO!", "GG, no re.", "ABSOLUTE CINEMA!"],
      lose: ["That's some cheeeeese!", "Come on bruh, I was lagging.", "Vou para o Porto."]
    },
    AFONSO: {
      start: ["This is my training arc. You're the side character.", "Prepare yourself. I won't hold back.", "Let him cook. You just watch."],
      pick: ["Let him cook."],
      dmg: ["Bro, chill.", "Emotional damage!", "Ouch. Noted."],
      low: ["Cautela..."],
      heal: ["Never in doubt."],
      win: ["I had to do it to em", "Too easy.", "Built different.", "DOMAIN EXPANSION!"],
      lose: ["It is what it is.", "Pain.", "We go again.", "I was not familiar with your game."]
    },
    MARQUES: {
      start: ["Deploy em produção. Sem testes.", "Fui eu que fiz a app. Sei onde estão os bugs.", "A iniciar o teste. Tu és o caso de erro."],
      pick: ["Não arrumo que já fiz a app"],
      dmg: ["*Sorriso Nervoso*", "Isso não está nos testes!", "Vou abrir um bug.", "Isso passou na revisão?"],
      low: ["Empate?"],
      heal: ["Já vais ver o que é bom para a tosse!"],
      win: ["Obviamente!", "Funciona como previsto.", "A app nunca mente."],
      lose: ["Que piroco!", "Bug na app, de certeza.", "Vou rever o código.", "It works in theory."]
    },
    LAGRIFA: {
      start: ["Que comece o ritual.", "Conta os teus turnos. O Emrakul já os contou.", "Quinze terrenos no deck. Hoje saem. Talvez."],
      pick: ["Emrraaakul!"],
      dmg: ["Annihilator 6, isso é que era!", "Só tenho 3 terrenos, calma!", "Quando o Emrakul chegar falamos."],
      low: ["Falta um turno para o Emrakul!"],
      heal: ["Nem queria!"],
      win: ["Reanimates!", "Marca aí Camelo!", "Combalhada!", "THE END IS HERE!", "THE ELDRAZI HAVE AWAKENED!"],
      lose: ["Que piroco de draws", "Nem um terreno para o Emrakul.", "Quinze terrenos e nenhum veio."]
    },
    MARCELO: {
      start: ["Não preferiam ficar em casa? Pronto, vamos lá.", "Vamos a isto, mas sem pressa.", "Que comece o concerto."],
      pick: ["Não preferiam fazer em casa?"],
      dmg: ["Isso pode-se fazer?", "Já acabou Jéssica?", "Espera, posso responder a isso?"],
      low: ["Alguém me explica o que está a acontecer?"],
      heal: ["Ah, então era assim que se fazia!"],
      win: ["O que é ‘Convoke’?", "Ain't no sunshine!", "No Woman No Cry.", "I Have a Dream."],
      lose: ["Não percebo!", "Kinda Racist.", "Tenho de estudar o deck..."]
    },
    "DR.PAULO": {
      start: ["Sim! O Paulo vem! E traz a maca.", "Deita-te aí, que isto não vai doer. Muito.", "Consulta marcada. Tu és o paciente."],
      pick: ["Sim! O Paulo vem!"],
      dmg: ["Doeu-me a mim, imagina a ti.", "Mais um bocadinho e tinha de preencher papelada.", "Não mexas. Quero ver se volta ao sítio sozinho.", "Interessante. A dor é toda tua.", "Isto vai deixar sequelas. Emocionais, pelo menos."],
      low: ["Pulsação fraca, caráter intacto.", "Tenho boas e más notícias. Esqueci-me das boas.", "Se alguém perguntar, morri de causas naturais."],
      heal: ["O tratamento é caro, mas funciona.", "Recuperação impressionante. Não estava à espera.", "A medicina moderna é uma coisa linda."],
      win: ["Diagnóstico: Fodeu.", "O paciente não resistiu.", "Lamento informar que não há nada a fazer.", "Hora da autópsia.", "Não sobreviveu à consulta.", "Declaro óbito. Próximo!", "A família pode vir buscar os pertences.", "Tenho aqui um atestado de óbito fresquinho."],
      lose: ["Claramente preciso de uma segunda opinião.", "Quem é que deixou este paciente operar?", "O prognóstico era bom. O médico é que não.", "Tenho de deixar de me automedicar."]
    }
  };
  // shared with the TV (big moments when a match is decided)
  window.X3_QUOTES = Q;
  // entering combat: at the start of a match (game 1, both at 20) each player says a "start" line, one after the other;
  // a duel of their own (a provokes, b answers) replaces the general lines for that pair
  const DUELS = [
    { a: "CAMELO", line: "Ratatatata!", b: "MIGUEL", reply: "Bro, that's MY line." },
    { a: "LAGRIFA", line: "Marca aí, Camelo: hoje é Emrakul.", b: "CAMELO", reply: "Um camelo nunca esquece um terreno que não saiu." },
    { a: "MARQUES", line: "Ativei os logs. Nada de batota, Zeca.", b: "ZECA", reply: "Logs? I am the logs." },
    { a: "LOMBA", line: "Zeca, o pai está a ver as tuas mãos.", b: "ZECA", reply: "Then the father shall watch me win." },
    { a: "DR.PAULO", line: "Gui, chegaste atrasado à consulta.", b: "GUI", reply: "Desde que chegue a tempo de te foder." },
    { a: "MIGUEL", line: "Chat, it's anime boy.", b: "AFONSO", reply: "Watch closely, chat. My final form." },
    { a: "GUI", line: "Zeca, mãos em cima da mesa.", b: "ZECA", reply: "My hands are wherever I want them." },
    { a: "LOMBA", line: "Robalo? Para o pai és peixinho.", b: "MIGUEL", reply: "Peixinho? Bro, I'm the whole ocean." },
    { a: "MARQUES", line: "Doutor, se eu crashar, reinicia-me.", b: "DR.PAULO", reply: "Já vi pacientes com melhor código." },
    { a: "AFONSO", line: "Your god is just a big squid.", b: "LAGRIFA", reply: "Diz isso ao Emrakul. Ele ouve." },
    { a: "MARCELO", line: "Pai, posso jogar em casa?", b: "LOMBA", reply: "Não. E come a sopa." },
    { a: "DR.PAULO", line: "Camelo, o que te dói hoje?", b: "CAMELO", reply: "Um camelo não sente dor. Só desilusão." },
    { a: "DR.PAULO", line: "Zeca, abre a boca e diz ‘batota’.", b: "ZECA", reply: "Batota é uma palavra forte, doutor." },
    { a: "MARCELO", line: "Chegaste a horas? Isso é que é novidade.", b: "GUI", reply: "Cheguei. E vou-me embora com a vitória." },
    { a: "MIGUEL", line: "Marquês, the app is lagging.", b: "MARQUES", reply: "A app está ótima. O problema és tu." }
  ];
  const PICK_MS = 5000, HIT_HOLD_MS = 6000, TYPE_CPS = 40, BIG_HIT = 3;
  const COUNTER_KINDS = ["dmg", "low", "heal", "win", "lose"];
  const RM = matchMedia("(prefers-reduced-motion: reduce)");
  const nk = s => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase();
  const bags = new Map();
  // every phrase on the phone is shown between “ ” (the TV adds the same marks itself)
  const draw = (key, kind) => { const q = drawRaw(key, kind); return q ? "\u201C" + q + "\u201D" : q; };
  function drawRaw(key, kind) {
    const list = Q[key] && Q[key][kind];
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0];
    let bag = bags.get(list);
    if (!bag || !bag.length) {
      const b = list.slice();
      for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
      if (bag && bag.last === b[b.length - 1]) [b[0], b[b.length - 1]] = [b[b.length - 1], b[0]];
      b.last = bag && bag.last;
      bags.set(list, bag = b);
    }
    const q = bag.pop();
    bag.last = q;
    return q;
  }

  const css = document.createElement("style");
  css.textContent = `
.x3q{position:fixed;z-index:80;pointer-events:none;opacity:0;transform:translateY(-6px) scale(.97);transform-origin:var(--tx,50%) 0;transition:opacity .18s ease,transform .18s ease;font-family:"Chakra Petch",system-ui,sans-serif}
.x3q.show{opacity:1;transform:none}
.x3q .tail{position:absolute;top:-11px;width:18px;height:12px;margin-left:-9px;background:var(--qa);clip-path:polygon(50% 0,100% 100%,0 100%)}
.x3q .box{background:var(--qa);color:#05070A;padding:12px 14px 14px;box-shadow:0 0 28px color-mix(in srgb,var(--qa) 55%,transparent);clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px)}
.x3q .hd{display:flex;justify-content:space-between;gap:10px;font-family:"JetBrains Mono",monospace;font-size:10px;font-weight:700;letter-spacing:.16em;margin-bottom:6px}
.x3q p{margin:0;font-size:20px;line-height:1.25;font-weight:700}
/* life counter: name under the photo, room for the phrase on the right */
.lc-half{position:relative}
.x3t{position:absolute;z-index:3;pointer-events:none;opacity:0;transform:translateX(-6px);transition:opacity .2s ease,transform .2s ease;font-family:"Chakra Petch",system-ui,sans-serif}
.x3t.show{opacity:1;transform:none}
.x3t .tail{position:absolute;left:-9px;top:22px;width:10px;height:14px;background:var(--a);clip-path:polygon(100% 0,0 50%,100% 100%)}
.x3t .box{border:1px solid var(--a);background:color-mix(in srgb,var(--a) 9%,#05070Af2);padding:9px 11px 11px;clip-path:polygon(10px 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%,0 10px)}
.x3t .hd{font-family:"JetBrains Mono",monospace;font-size:10px;letter-spacing:.14em;color:var(--dim);margin-bottom:5px}
.x3t p{margin:0;font-size:15px;line-height:1.3;font-weight:600;color:var(--ink)}
.x3t p{display:grid}.x3t p>.gh,.x3t p>.tw{grid-area:1/1}.x3t .gh{visibility:hidden}
.x3t .car{display:inline-block;width:7px;height:14px;background:var(--a);vertical-align:-2px;margin-left:3px;animation:x3car 1s steps(1) infinite}
@keyframes x3car{50%{opacity:0}}
.x3r{position:fixed;z-index:80}
.x3r .tail{left:var(--tl,50%);top:-11px;width:18px;height:12px;margin-left:-9px;clip-path:polygon(50% 0,100% 100%,0 100%)}
.x3r p{font-size:14px}

@media (max-height:700px){.x3t p{font-size:13.5px}}
@media (prefers-reduced-motion:reduce){.x3q,.x3t{transition:none}.x3t .car{animation:none}}`;
  document.head.appendChild(css);

  /* ---------- pick bubble ---------- */
  const el = document.createElement("div");
  el.className = "x3q";
  el.setAttribute("aria-live", "polite");
  el.innerHTML = '<div class="tail"></div><div class="box"><div class="hd"><span>■ IDENTITY SELECTED</span><span class="nm"></span></div><p></p></div>';
  document.body.appendChild(el);
  const nm = el.querySelector(".nm"), tx = el.querySelector("p"), tail = el.querySelector(".tail");
  let cur = null, card = null, hideT = 0;

  function place() {
    if (!card || !card.isConnected) return;
    const g = card.parentElement.getBoundingClientRect(), c = card.getBoundingClientRect();
    const app = document.querySelector(".app");
    el.style.setProperty("--qa", (app && getComputedStyle(app).getPropertyValue("--a").trim()) || "#36E3FF");
    const left = g.left + 6, width = g.width - 12;
    el.style.left = left + "px";
    el.style.width = width + "px";
    let top = c.bottom + 12;
    const h = el.offsetHeight || 80, flip = top + h > window.innerHeight - 8;
    if (flip) top = c.top - 12 - h;
    el.style.top = top + "px";
    const cx = c.left + c.width / 2 - left;
    tail.style.left = cx + "px";
    tail.style.top = flip ? "auto" : "-11px";
    tail.style.bottom = flip ? "-11px" : "auto";
    tail.style.transform = flip ? "rotate(180deg)" : "none";
    el.style.setProperty("--tx", cx + "px");
  }
  const hidePick = () => el.classList.remove("show");

  function checkPick() {
    const on = document.querySelector(".pcard.on");
    const label = on ? (on.querySelector("span") || on).textContent : "";
    const key = on ? nk(label) : null;
    if (!on || !(Q[key] && Q[key].pick)) { cur = null; card = null; clearTimeout(hideT); hidePick(); return; }
    card = on;
    if (key !== cur) {
      cur = key;
      nm.textContent = label.trim();
      tx.textContent = draw(key, "pick");
      hidePick();
      place();
      requestAnimationFrame(() => { place(); el.classList.add("show"); });
      clearTimeout(hideT);
      hideT = setTimeout(hidePick, PICK_MS);
    } else place();
  }

  /* ---------- life counter bubbles ---------- */
  const halves = new WeakMap(), plain = new WeakMap();
  const num = s => { const m = /-?\d+/.exec((s || "").replace("−", "-")); return m ? parseInt(m[0], 10) : null; };

  function lifeOf(half) {
    const t = half.querySelector(".lc-total");
    if (!t) return null;
    let s = "";
    t.childNodes.forEach(n => { if (n.nodeType === 3) s += n.nodeValue; });
    return num(s);
  }

  function setupHalf(half, key) {
    const b = document.createElement("div");
    b.className = "x3t";
    b.setAttribute("aria-live", "polite");
    b.innerHTML = '<div class="tail"></div><div class="box"><div class="hd"></div><p><span class="gh" aria-hidden="true"></span><span class="tw"><span class="tx"></span><span class="car"></span></span></p></div>';
    half.appendChild(b);
    return { key, b, prev: null, dmgFired: false, healFired: false, timers: [] };
  }

  function placeHalf(half, st) {
    const who = half.querySelector(".lc-who"), av = half.querySelector(".lc-av");
    if (!who || !av) return;
    // measure against the half itself (the photo is positioned, so offsetLeft/Top would mix parents)
    const h = half.getBoundingClientRect(), a = av.getBoundingClientRect(), flip = half.classList.contains("flip");
    const left = (flip ? h.right - a.left : a.right - h.left) + 10, top = flip ? h.bottom - a.bottom : a.top - h.top;
    st.b.style.left = left + "px";
    st.b.style.right = (parseFloat(getComputedStyle(half).paddingRight) || 14) + "px";
    st.b.style.top = top + "px";
  }

  function say(half, st, kind) { return sayText(half, st, draw(st.key, kind)); }
  // shows a phrase in a half; returns how long the typing takes (ms), 0 if nothing was said
  function sayText(half, st, q) {
    if (!q) return 0;
    st.timers.forEach(clearTimeout); st.timers = [];
    reserve(st.b, q);
    placeHalf(half, st);
    const t = st.b.querySelector(".tx");
    st.b.querySelector(".hd").textContent = "▸ TX // " + ((half.querySelector(".lc-who b") || {}).textContent || st.key).trim();
    st.b.classList.add("show");
    if (RM.matches) { t.textContent = q; }
    else {
      t.textContent = "";
      for (let i = 1; i <= q.length; i++) st.timers.push(setTimeout(() => { t.textContent = q.slice(0, i); }, i * 1000 / TYPE_CPS));
    }
    const typing = RM.matches ? 0 : q.length * 1000 / TYPE_CPS;
    st.timers.push(setTimeout(() => st.b.classList.remove("show"), typing + HIT_HOLD_MS));
    return Math.max(typing, 1);
  }

  /* ---------- entering combat ---------- */
  const greeted = new Map(); // pair → "said" (this match) | "played" (that match went on: a rematch may greet again)
  const START_GAP_MS = 800;  // the answer starts this long after the first line has finished typing
  function checkStart(list) {
    if (list.length !== 2) return;
    const g = document.querySelector(".lc-game");
    const fresh = !!g && /^GAME 1\b.*0\D+0/.test(g.textContent || "") && list.every(x => lifeOf(x.half) === 20);
    const pair = list.map(x => x.st.key).sort().join("|");
    if (!fresh) { if (greeted.get(pair) === "said") greeted.set(pair, "played"); return; }
    if (greeted.get(pair) === "said") return;
    greeted.set(pair, "said");
    const [x, y] = list, d = DUELS.find(d => (d.a === x.st.key && d.b === y.st.key) || (d.a === y.st.key && d.b === x.st.key));
    let first, second, q1, q2;
    if (d) { first = d.a === x.st.key ? x : y; second = first === x ? y : x; q1 = "\u201C" + d.line + "\u201D"; q2 = "\u201C" + d.reply + "\u201D"; }
    else {
      [first, second] = Math.random() < 0.5 ? [x, y] : [y, x];
      q1 = first.p.start ? draw(first.st.key, "start") : null; q2 = second.p.start ? draw(second.st.key, "start") : null;
    }
    const t = sayText(first.half, first.st, q1);
    const go = () => { if (second.half.isConnected) sayText(second.half, second.st, q2); };
    if (q2) t ? setTimeout(go, t + START_GAP_MS) : go();
  }

  function checkCounter() {
    const list = [];
    document.querySelectorAll(".lc-half").forEach(half => {
      const key = nk((half.querySelector(".lc-who b") || {}).textContent);
      const p = Q[key];
      if (!p || !COUNTER_KINDS.concat("start").some(k => p[k])) return;
      let st = halves.get(half);
      if (!st || st.key !== key) { if (st) st.b.remove(); st = setupHalf(half, key); halves.set(half, st); }
      if (!st.b.isConnected) half.appendChild(st.b);
      placeHalf(half, st);
      list.push({ half, st, p });
    });
    checkStart(list);
    const out = [];
    document.querySelectorAll(".lc-half").forEach(half => {
      const it = list.find(x => x.half === half);
      const life = lifeOf(half);
      if (!it || life === null) {
        const pv = plain.get(half);
        if (life !== null) plain.set(half, life);
        out.push({ half, life, died: life !== null && pv !== undefined && pv > 0 && life <= 0 });
        return;
      }
      const { st, p } = it;
      const dEl = half.querySelector(".lc-delta");
      const delta = dEl ? num(dEl.textContent) : null;
      const min = p.dmgMin || BIG_HIT;
      if (delta === null || delta > -min) st.dmgFired = false;
      if (delta === null || delta <= 0) st.healFired = false;
      const prev = st.prev;
      st.prev = life;
      let kind = null, died = false;
      if (prev !== null && life !== prev) {
        if (life < prev) {
          if (prev > 0 && life <= 0) { kind = "lose"; died = true; }
          else if ((prev >= 10 && life < 10) || (prev >= 5 && life < 5)) kind = "low";
          if (delta !== null && delta <= -min && !st.dmgFired) { st.dmgFired = true; kind = kind || "dmg"; }
        } else if (delta !== null && delta > 0 && !st.healFired) { st.healFired = true; kind = "heal"; }
      }
      if (kind && !p[kind] && kind === "low" && p.dmg && delta !== null && delta <= -min) kind = "dmg";
      if (kind && p[kind]) say(half, st, kind);
      out.push({ half, life, died });
    });
    // the opponent of a player who just reached 0 says the "win" line
    if (out.length === 2) out.forEach((o, i) => {
      if (!o.died) return;
      const other = list.find(x => x.half === out[1 - i].half);
      if (other && other.p.win && out[1 - i].life > 0) say(other.half, other.st, "win");
    });
  }


  /* ---------- match results (league "your match" card and knockout cards) ---------- */
  const seen = new Set(), live = [];
  // the full phrase sits invisible under the typed text, so the bubble has its final size from the first letter
  function reserve(b, q) { const g = b.querySelector(".gh"); if (g) { g.textContent = q; g.appendChild(document.createElement("span")).className = "car"; } }
  function typeInto(b, name, q) {
    reserve(b, q);
    b.querySelector(".hd").textContent = "\u25B8 TX // " + name;
    const t = b.querySelector(".tx"), timers = [];
    if (RM.matches) t.textContent = q;
    else { t.textContent = ""; for (let i = 1; i <= q.length; i++) timers.push(setTimeout(() => { t.textContent = q.slice(0, i); }, i * 1000 / TYPE_CPS)); }
    return (RM.matches ? 0 : q.length * 1000 / TYPE_CPS) + HIT_HOLD_MS;
  }
  function resultBubble(card, anchor, side, name, kind) {
    const q = draw(nk(name), kind);
    if (!q) return;
    const b = document.createElement("div");
    b.className = "x3t x3r";
    b.setAttribute("aria-live", "polite");
    b.innerHTML = '<div class="tail"></div><div class="box"><div class="hd"></div><p><span class="gh" aria-hidden="true"></span><span class="tw"><span class="tx"></span><span class="car"></span></span></p></div>';
    const app = document.querySelector(".app") || document.body;
    ["--a", "--dim", "--ink"].forEach(v => b.style.setProperty(v, getComputedStyle(app).getPropertyValue(v)));
    document.body.appendChild(b);
    const it = { b, card, anchor, side };
    live.push(it);
    placeResult(it);
    requestAnimationFrame(() => { placeResult(it); b.classList.add("show"); });
    const total = typeInto(b, name.trim(), q);
    setTimeout(() => { b.classList.remove("show"); setTimeout(() => { b.remove(); live.splice(live.indexOf(it), 1); }, 300); }, total);
  }
  function placeResult(it) {
    if (!it.anchor.isConnected) { it.b.style.display = "none"; return; }
    it.b.style.display = "";
    const c = it.card.getBoundingClientRect(), a = it.anchor.getBoundingClientRect();
    const w = Math.max(140, c.width / 2 - 18);
    const left = it.side === "L" ? c.left + 12 : c.right - 12 - w;
    it.b.style.width = w + "px";
    it.b.style.left = left + "px";
    const peers = live.filter(x => x.card === it.card).map(x => x.anchor.getBoundingClientRect().bottom);
    it.b.style.top = (Math.max(a.bottom, ...peers) + 12) + "px";
    it.b.style.setProperty("--tl", Math.min(w - 16, Math.max(16, a.left + a.width / 2 - left)) + "px");
  }
  const placeResults = () => live.forEach(placeResult);

  const nameOf = el => { let s = ""; el.childNodes.forEach(n => { if (n.nodeType === 3) s += n.nodeValue; }); return s.trim(); };
  function checkResults() {
    // league: the device player's match card
    document.querySelectorAll(".panel.hot").forEach(card => {
      const vs = card.querySelector(".vs"), sc = vs && vs.querySelector(".score");
      if (!sc) return;
      const m = /(\d+)\D+(\d+)/.exec(sc.textContent || "");
      if (!m || m[1] === m[2]) return;
      const who = vs.querySelectorAll(".who");
      if (who.length < 2) return;
      const head = card.querySelector(".mono.row span"), round = [...document.querySelectorAll("b")].find(x => /^ROUND /.test(x.textContent || ""));
      const key = "L|" + (round ? round.textContent : "") + "|" + (head ? head.textContent : "") + "|" + nameOf(who[0]) + "|" + nameOf(who[1]);
      if (seen.has(key)) return;
      seen.add(key);
      const leftWon = +m[1] > +m[2];
      resultBubble(card, who[0], "L", nameOf(who[0]), leftWon ? "win" : "lose");
      resultBubble(card, who[1], "R", nameOf(who[1]), leftWon ? "lose" : "win");
    });
    // knockout cards
    document.querySelectorAll(".panel.ko").forEach(card => {
      const sides = card.querySelectorAll(".side.win, .side.lose");
      if (sides.length < 2) return;
      const label = card.querySelector(".mono.row span");
      const key = "K|" + (label ? label.textContent : "") + "|" + nameOf(sides[0]) + "|" + nameOf(sides[1]);
      if (seen.has(key)) return;
      seen.add(key);
      [0, 1].forEach(i => resultBubble(card, sides[i], i ? "R" : "L", nameOf(sides[i]), sides[i].classList.contains("win") ? "win" : "lose"));
    });
  }

  let q = 0;
  function run() { q = 0; checkPick(); checkCounter(); checkResults(); placeResults(); }
  new MutationObserver(() => { if (!q) { q = 1; requestAnimationFrame(run); } })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", () => { place(); checkCounter(); });
  document.addEventListener("scroll", () => { place(); placeResults(); }, true);
  run();
})();
