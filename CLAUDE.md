# MedTools — Turni specializzandi Pronto Soccorso

Documento di passaggio dalla conversazione con Claude (chat) a VS Code.
Contiene: obiettivo, tutte le regole dette finora, gestione dell'anno di specializzazione, com'è fatto il file Excel attuale, punti aperti e proposta di stack/hosting gratuito.

Convenzioni: **[detto]** = regola dichiarata dall'utente; **[assunzione]** = interpretazione mia, da confermare; **[TODO]** = non ancora fatto; **[dubbio]** = punto aperto da rivedere insieme.

> Salvato come `CLAUDE.md` nella root del repo: se apri questa cartella con Claude Code (anche dentro VS Code) viene letto in automatico a ogni sessione, senza doverlo incollare di nuovo.

---

## 1. Obiettivo

Costruire uno strumento **generico** per compilare ogni mese i turni di **tutti gli specializzandi** (PS, OBI, Pediatria Urgenza), non solo del IV anno. **[detto]**

Requisiti espressi:

- Lo strumento è usabile da tutti gli specializzandi (III, IV e V anno), ognuno con le regole del proprio anno. Le regole definite finora restano valide. **[detto]**
- Le regole si applicano da sole ogni mese e precompilano il calendario. **[detto]**
- Il foglio delle disponibilità (ferie/assenze) alimenta l'assegnazione dei turni di **tutti** gli anni: ognuno compila le proprie assenze. **[detto]**
- Le persone si possono **aggiungere (e togliere) in modo flessibile durante l'anno**, non solo all'inizio. **[detto]**
- L'anno di specializzazione **si resetta a fine ottobre**, quando il V anno se ne va. **[detto]** Vedi sezione 3.
- Il **primo anno gestito dall'app parte da novembre 2026**. **[detto]**
- Panoramica per medico: turni fatti per tipo, ferie/assenze, come nel foglio "Ottobre 2026" dell'Excel originale. **[detto]**
- Riequilibrare carico e tipologia di turni usando lo storico multi-mese, che si azzera a novembre. **[detto]**
- Interfaccia migliore di Excel: web app accessibile a tutti, pubblicata gratis, codice gestito in VS Code. **[detto]**
- Repository GitHub creato dall'utente: `https://github.com/incardo/medtools.git`.

Decisione presa: si procede con una **web app vera** (non solo una dashboard da chat).

---

## 2. Persone

Le persone sono un'**anagrafica unica**, non una lista fissa per anno. Ogni persona ha:

- un **anno di corso** (III, IV, V) che dipende dall'anno di specializzazione in corso (vedi sezione 3);
- un periodo di **attività** (`attivo dal` / `attivo fino al`), così si può aggiungere qualcuno a metà anno o farlo uscire prima, senza toccare i mesi già chiusi. **[detto]** (flessibilità) / **[assunzione]** (forma con date)
- anche **più periodi** nello stesso anno, per chi esce e rientra (27/11/2026) **[detto]**: una riga per persona nella scheda Persone, con "+ periodo" per il rientro e un avviso se due periodi si sovrappongono. Ogni periodo è un'iscrizione (`Enrollment`); l'anno di corso vale per tutti i periodi dell'anno.
- l'eventuale interesse a coprire **Bambi** (turno facoltativo, vedi sezione 4);
- per **ogni periodo**, i **turni che copre** (01/12/2026) **[detto]**: caselle PS giorno (alti, verdi, autonomo), **Turno lungo** (04/12/2026 **[detto]**: non tutti vogliono farlo; solo V e IV anno, regola `'manual'` in `YEAR_COVER_GROUPS`: dà solo l'avviso a mano e "non copre" nel menu, **non** cambia il bilanciamento), Notte PS, OBI, Ped Urg, Ambulatorio; ✓ = coperto, **di default tutte**. Il motore assegna solo le tipologie spuntate; a mano resta possibile, con un avviso ("Scheda Persone: non copre …"). Le caselle restringono soltanto: valgono prima le regole dell'anno di corso (le tipologie mai previste per l'anno mostrano "—"). Chi ha caselle tolte si bilancia con il suo anno **solo sui tipi che copre**, non su totale, weekend e festivi (nel punteggio, al posto del suo totale vale la media di chi copre tutto). La composizione mostra per ogni anno "Coprono: …". In codice: `Enrollment.covers`, `COVER_GROUPS`, `coversOf` (`packages/engine/src/types.ts`), `Roster.coversOn`/`restricted`/`excludedFrom`. Sostituisce la vecchia casella "No OBI" (`Person.noObi`), che vale ancora come OBI tolto finché non si tocca una casella della persona.

Ognuno segue le regole del proprio anno di corso; l'unica **eccezione personale** sono i turni che copre. **[detto]** (01/12/2026)

Il motore assegna una persona solo nei giorni in cui è attiva. Chi entra a metà anno, o esce e rientra, **non viene messo in pari** con gli altri: i turni si bilanciano **in proporzione ai giorni di presenza** (sezione 6, regola 10). **[detto]** (26/12/2026)

**Nomi e composizione** **[detto]**:

- Persone e nomi si possono **aggiungere, togliere o modificare in qualsiasi momento**.
- L'app mostra una **tabella della composizione corrente**: chi c'è oggi in ogni anno di corso (III, IV, V).
- La composizione caricata nell'app (V anno 14–15 persone, vedi database online) è quella **effettiva** e si corregge a mano dalla scheda Persone. **[detto]** Solo i **test** usano nomi fittizi.

**Gruppo noto per il V anno 2026/27:** Incardona, Somenzi, Cortesia, Serra, più chi rientra (nomi da definire). **[detto]**

---

## 3. Anno di specializzazione e passaggio d'anno

- L'anno di specializzazione va da **novembre a ottobre**. **[detto]** (reset a fine ottobre)
- Primo anno gestito dall'app: **novembre 2026 – ottobre 2027**. **[detto]**
- A fine ottobre il **V anno esce**. **[detto]**
- Al 1° novembre la **promozione è automatica**: III → IV, IV → V. **[detto]** Entra un **nuovo III anno**. **[assunzione]**
- In **qualsiasi momento** si possono aggiungere o togliere persone, anche subito dopo la promozione. **[detto]** Il gruppo non passa 1:1 all'anno dopo: alcuni escono, altri **rientrano**.
  - Esempio novembre 2026: il gruppo IV anno 2025/26 passa al **V anno**, ma Aluffi e Topalli vanno via. Restano Incardona, Somenzi, Cortesia, Serra, più chi rientra. **[detto]**
  - Chi rientra viene riattivato in anagrafica con una nuova iscrizione, senza ricrearlo da zero. **[detto]**
- Le **regole sono legate all'anno di corso**, non alla persona: chi passa dal IV al V anno adotta automaticamente le regole del V anno. **[detto]**
- Il **V anno finisce il 27 ottobre, incluso** (dal 28 non c'è più). **[detto]** Negli ultimi giorni di ottobre i suoi turni li coprono IV e III anno; l'**OBI solo il IV anno**. **[detto]** La data resta un parametro dell'anno, modificabile.
- **Storico multi-mese** per il riequilibrio, che **si azzera a novembre**. **[detto]**
- Le **regole per anno non cambiano** da un anno all'altro. **[detto]**
- Chi esce non viene cancellato: resta in archivio con i suoi turni. **[assunzione]**

- Chi rientra viene **assegnato a mano** al proprio anno di appartenenza. **[detto]**

---

## 4. Tipi di turno (slot)

| Codice | Significato | Note |
|---|---|---|
| `PS_LUNGO` | PS **turno lungo**, dalle 12 alle 18 | **facoltativo**, **solo a mano**, **lun–ven** (non nei festivi), **V o IV anno**; occupa mattina e pomeriggio (disponibilità e doppi turni); se svolto **conta** in Panoramica (colonna "Lungo", senza confronto con la media) e nel totale, quindi nel bilanciamento. Prima colonna del PS nel calendario **[detto]** (02/12/2026). Casella "Turno lungo" nella scheda Persone per chi non lo fa (04/12/2026) |
| `PS_ALTI_M` / `PS_ALTI_P` | PS codici alti, mattina / pomeriggio | 2 posti alti per fascia; venerdì pomeriggio V + IV **[detto]** (14/10/2026) |
| `PS_AUTO_M` / `PS_AUTO_P` | PS **autonomo**, mattina / pomeriggio | **V anno**, **lun–ven** (nel weekend non c'è, 10/10/2026); **conta nel bilanciamento** **[detto]** (06/10/2026) |
| `PS_VERDI_M` / `PS_VERDI_P` | PS codici bassi ("verdista"), mattina / pomeriggio | 1 posto per fascia |
| `PS_NOTTE` | PS notte | |
| `OBI_M` / `OBI_P` | Osservazione breve, mattina / pomeriggio | |
| `PEDU_M` / `PEDU_P` | Pediatria Urgenza, mattina / pomeriggio | mattina feriale: **2 posti** (un IV e un III anno); pomeriggio: 1 posto (IV); weekend: un IV per 12h |
| `BAMBI` | Bambi | **facoltativo**: può restare scoperto; si assegna solo a chi è interessato; **non entra nel bilanciamento** **[detto]** |
| `AMB` | Ambulatorio | coperto dal **III anno** **[detto]** |
| `ORTO` / `RADIO` / `ANEST` / `CHIR` | Ortopedia, Radiologia, Anestesia, Chirurgia | **facoltativi**, **lun–ven**, tutto il giorno (senza mattina/pomeriggio); **V o IV anno**; **solo a mano**; **fuori dal bilanciamento e dal totale**; chi è in reparto quel giorno non riceve altri turni **[detto]** (06/10/2026) |

L'**alti opzionale** (`PS_OPZ`) è stato **tolto** il 06/10/2026 **[detto]**: le celle già salvate restano nel database ma l'app non le mostra né le conta.

Fasce per la disponibilità: `mattina`, `pomeriggio`, `notte` (3 righe per giorno).

---

## 5. Regole per anno di corso

Le regole seguono l'anno di corso, non i nomi (vedi sezione 3).

### IV anno **[detto]**

- Ped Urg mattina **e** pomeriggio, **tutti i giorni**.
- **Notte**: martedì e giovedì, nei weekend V + IV e IV + ruota comune del ciclo e nei super festivi (vedi "Notti"), scelto dal motore. **[detto]** (10/10/2026) Da gennaio ad aprile 2027 anche due venerdì ogni quattro, e il martedì e giovedì entrambi i posti (il secondo se c'è un IV libero, altrimenti ruota comune). **[detto]** (01/12/2026, 04/12/2026) Non fa l'OBI del lunedì.
- PS **lunedì, mercoledì, venerdì**: mattina **verdi**, pomeriggio **alti**.
- PS **martedì e giovedì**: mattina **alti**, pomeriggio **verdi**.
- Nel weekend Ped Urg è coperto da **un solo specializzando** per mattina e pomeriggio insieme.
- **Blocco Ped Urg**: la stessa persona copre Ped Urg dal **venerdì pomeriggio** al **lunedì mattina** (ven P, sab 12h, dom 12h, lun M), poi smonto, di preferenza il martedì (non obbligatorio). **[detto]** È una **preferenza forte**: se la persona non è disponibile in uno dei giorni, il blocco si spezza invece di lasciare il posto scoperto; nessun avviso se si spezza a mano. I blocchi **ruotano in automatico** tra i IV anno grazie al riequilibrio. **[detto]**

### V anno **[detto]** (riscritte il 06/10/2026)

- Organico: **14–15 persone**.
- PS **tutti i giorni**, mattina e pomeriggio: **uno agli alti** (nel weekend 12h) e, dal lunedì al venerdì, **uno autonomo** (`PS_AUTO`, conta nel bilanciamento). **Nel weekend l'autonomo non è coperto.** **[detto]** (10/10/2026)
- **Venerdì mattina**: **tre** V anno, due agli alti e uno autonomo. **Venerdì pomeriggio**: uno agli **alti** (con un IV) e uno **autonomo**; verdi al III. **[detto]** (14/10/2026)
- **OBI** mattina **e** pomeriggio, solo V anno, anche il lunedì. Nel **weekend** l'OBI lo copre **la stessa persona sabato e domenica** (12h al giorno), con **smonto il lunedì**; i weekend di OBI **ruotano** tra i V anno, così ogni weekend c'è una persona diversa nei vari mesi (va prima a chi ne ha fatti meno nell'anno).
- **Al massimo 2 weekend al mese** per persona; anche **una sola giornata** conta come weekend (due sabati = tetto raggiunto). **[detto]** (06/10/2026) È una preferenza forte (`MAX_WEEKENDS`, `WEIGHTS.weekendCap`, `COST.weekendCap`), con avviso nel calendario se superato. Senza l'autonomo nel weekend (10/10/2026) ogni weekend impegna 4–5 V anno diversi (alti sab, alti dom = notte di ven, OBI, notti di sab e dom se sono del V anno).
- **Notti**: tutte le notti dal lunedì al venerdì e le notti dei weekend del ciclo con il V anno (vedi "Notti"), distribuite in modo **bilanciato**.
- **Weekend in PS** (alti 12h): chi fa la **notte di venerdì** fa la **domenica** tutto il giorno; chi fa il **sabato** di giorno fa la **notte di domenica** (**eccezione**: nei weekend IV + ruota comune la notte di domenica non è del V anno e il collegamento salta **[detto]** (10/10/2026); da gennaio ad aprile 2027, quando la notte di venerdì è del IV anno, la domenica va a un V anno qualsiasi **[detto]** (01/12/2026)); la **notte di sabato** ruota tra i V anno. Nel motore sono preferenze forti: se la persona non è disponibile, il posto va a un altro V anno.
- A fine anno (ultimi giorni di ottobre) non c'è più: i suoi turni li coprono IV e III anno.
- Eventuali giorni d'esame (es. 5 ottobre 2026) sono **parametri del mese**, non regole fisse (vedi sezione 8).

### III anno **[detto]**

- PS **lunedì e mercoledì**: mattina **alti**, pomeriggio **verdi**. **[detto]** (06/10/2026)
- PS **martedì e giovedì**: mattina **verdi**, pomeriggio **alti**.
- PS **venerdì pomeriggio**: **verdi** (il venerdì mattina c'è l'ambulatorio).
- PS nel weekend: una persona agli **alti per 12h** (mattina + pomeriggio) e una ai **verdi per 12h**; la **domenica si scambiano** (chi sabato era agli alti va ai verdi e viceversa). **[detto]**
- **Ambulatorio** solo il **giovedì e venerdì**; gli altri giorni non serve copertura. **[detto]**
- **Ped Urg mattina**, insieme a un IV anno (secondo posto di Ped Urg mattina) tutti i giorni tranne i wekkend. **[detto]**


### Weekend in PS **[detto]**

- PS codici alti: **V anno** e **un III anno**. Nessun autonomo. **[detto]** (10/10/2026)
- Il V anno fa gli alti **12h**: la stessa persona copre mattina e pomeriggio. La **domenica** lo sostituisce **un altro V anno** (mai la stessa persona del sabato): chi ha fatto la notte di venerdì. Chi fa il sabato fa la notte di domenica. **[detto]**
- PS codici bassi (verdi): **un III anno**.
- I due III anno fanno 12h ciascuno (alti e verdi) e la domenica si scambiano. **[detto]** Nel motore lo scambio è una preferenza: se uno dei due non è disponibile la domenica, il posto va a un altro III anno.

### PS feriale: schema risultante (14/10/2026)

| | Mattina: alti | Mattina: verdi | Mattina: autonomo | Pomeriggio: alti | Pomeriggio: verdi | Pomeriggio: autonomo |
|---|---|---|---|---|---|---|
| Lun | V + III | IV | V | V + IV | III | V |
| Mar | V + IV | III | V | V + III | IV | V |
| Mer | V + III | IV | V | V + IV | III | V |
| Gio | V + IV | III | V | V + III | IV | V |
| Ven | V + V | IV | V | V + IV | III | V |

Ogni posto PS feriale ha un anno di corso. In codice: `PS_FERIALE` in `packages/engine/src/rules.ts`.

### Notti **[detto]** (10/10/2026)

| | Posto 1 | Posto 2 |
|---|---|---|
| Lun, Mer, Ven | V anno | ruota comune |
| Mar, Gio | V anno | IV anno |
| Weekend (sab e dom notte), ciclo di 4 | V anno → IV anno → V anno → V anno | IV anno → ruota comune → IV anno → ruota comune |
| Super festivi (24, 25, 26, 31 dicembre, 1 gennaio) | V anno | IV anno (mai ruota comune) |

Weekend: il ciclo **V + IV → IV + RC → V + IV → V + RC** continua da un mese all'altro **senza ripartire** a ogni mese. **[detto]** (10/10/2026) Il primo weekend del ciclo è quello di sabato 7 novembre 2026 (`NIGHT_CYCLE_START`); la domenica va con il suo sabato (es. domenica 1 novembre 2026 = weekend del 31 ottobre, V + RC). I super festivi prevalgono su giorno e weekend. In codice: `nightPlan`, `NIGHT_CYCLE`, `weekendCycle`, `SUPER_FESTIVI` in `packages/engine/src/rules.ts`.

**Dal 1° gennaio al 30 aprile 2027** **[detto]** (01/12/2026), perché in quei mesi ci saranno meno V anno (prima e dopo vale la tabella sopra):

| | Posto 1 | Posto 2 |
|---|---|---|
| Lun, Mer | V anno | ruota comune |
| Mar, Gio | **IV anno** | **IV anno se libero, altrimenti ruota comune** **[detto]** (04/12/2026) |
| Ven prima dei weekend 2 e 4 del ciclo (IV + RC, V + RC) | **IV anno** | ruota comune |
| Ven prima dei weekend 1 e 3 del ciclo (V + IV) | V anno | ruota comune |
| Weekend e super festivi | come sopra | come sopra |

Il venerdì del IV alterna **sul ciclo dei weekend**, non sul mese **[detto]**: in genere 2 al mese, a volte 3 nei mesi con 5 venerdì. Quel weekend la domenica gli alti 12h vanno a un V anno qualsiasi, senza collegamento con la notte di venerdì **[detto]**. Il V anno perde le notti di martedì e giovedì. In codice: `NIGHTS_2027_FROM`, `NIGHTS_2027_TO`, `inNights2027`, `IV_FRIDAY_CYCLE`, `isIvFriday`; il secondo IV di mar/gio è `isIvSecondNight` → `Position.lastPass`: il motore lo riempie **per ultimo**, dopo gli altri posti (a metà dei tentativi dopo quelli del giorno, all'altra metà dopo quelli di tutto il mese), solo con un IV libero quel giorno e il giorno dopo, senza altre notti nella settimana e senza saltare uno smonto; altrimenti scrive "Ruota comune". Così non toglie IV anno alla Ped Urg o al PS. Tra i 200 tentativi preferisce quelli con più secondi IV (`COST.ivSecondNight`).

Dopo l'uscita del V anno (28–31 ottobre) autonomo e notti del V anno passano a IV o III anno, come gli altri suoi posti. **[detto]** (10/10/2026)

### Festivi **[detto]** (11/11/2026)

- Lista: festivi nazionali italiani (1/1, 6/1, Pasqua, Pasquetta, 25/4, 1/5, 2/6, 15/8, 4/10 San Francesco dal 2026, 1/11, 8/12, 25/12, 26/12) più il **31 dicembre**. **Niente santo patrono**; il **24 dicembre non è festivo** (resta super festivo solo per la notte). Pasqua calcolata ogni anno. In codice: `packages/engine/src/holidays.ts` (`festivoName`, `isFestivoFeriale`, `festiviBetween`).
- Un festivo **dal lunedì al venerdì** segue lo **schema del sabato** di giorno (12h: PS alti V + III, verdi III, OBI V, Ped Urg IV; niente autonomo, ambulatorio, Ped Urg del III, reparti). I festivi di sabato o domenica non cambiano niente.
- **Notte**: resta quella del giorno della settimana (per ora); i super festivi prevalgono.
- **Smonto il giorno dopo** per chi fa 12h nel festivo (preferenza, avviso).
- Il festivo **non continua il weekend**: se è attaccato (venerdì o lunedì), di giorno lo coprono **persone diverse** da quelle del weekend (preferenza forte `WEIGHTS.festivoWeekend`, `COST.festivoWeekend`, avviso). Il blocco Ped Urg parte dal sabato se il venerdì è festivo e finisce la domenica se il lunedì è festivo.
- **Contatore separato** dei giorni festivi lavorati (lun–ven), bilanciato dentro ogni anno di corso con lo storico (`extraHistory.festivi`, `WEIGHTS.festivo`, `COST.spreadFestivi`); non conta nei giorni di weekend né nel tetto di weekend. Panoramica: colonna **Festivi (lun–ven)**.
- Evidenziati in rosso leggero in Disponibilità, Calendario, Excel e PDF; tabella dei festivi dell'anno nella scheda Regole.

### Vincoli per gruppo **[detto]**

III, IV e V anno sono persone con un nome. I vincoli valgono per loro:

- III anno **non** può coprire **Ped Urg al pomeriggio**, né OBI, né i reparti facoltativi, né il PS turno lungo (02/12/2026). Può invece coprire il PS al pomeriggio (es. nel weekend). **[detto]** 
- V anno: nessuna restrizione (finché è presente).

### Ruota comune **[detto]**

- Sono persone **a caso**, non gestite in anagrafica: nel tool resta l'etichetta generica **"Ruota comune"**, assegnabile a un turno al posto di un nome.
- Ruota comune copre **solo notti in PS**: il secondo posto di lun, mer, ven e dei weekend IV + RC e V + RC del ciclo (vedi "Notti"). **[detto]** (10/10/2026) Da gennaio ad aprile 2027 anche il martedì e giovedì, quando non c'è un secondo IV anno libero. **[detto]** (04/12/2026) Mai nei super festivi.
- Nel motore è anche il ripiego per le notti lun–ven quando nessuno dell'anno previsto è disponibile. **[assunzione]**
- La ruota comune **non entra** nel bilanciamento né nella panoramica per medico. **[detto]**
- Nel calendario, accanto a "Notte PS", c'è una colonna **"Ruota comune / IV"** (secondo posto di notte). Dove la regola prevede la ruota comune, il motore scrive "Ruota comune" e il nome si scrive a mano (testo libero); dove prevede un IV anno, lo sceglie il motore.
- Uno specializzando messo a mano nel posto della ruota comune **conta come una notte**: nella panoramica e nel **bilanciamento**. Valgono le regole trasversali (smonto dopo la notte, un turno al giorno). **[detto]** In codice: slot `PS_NOTTE` con `idx` 1, `years: []` dove è della ruota comune; il nome della ruota comune resta in `ruotaNames`.

---

## 6. Regole trasversali

Valgono per tutte le persone assegnate dal motore, di qualsiasi anno. **[detto]**

1. Una persona con un turno assegnato **non riceve altri turni lo stesso giorno**. Se succede a mano (es. poche persone), il calendario lo segnala in base alla fascia **[detto]** (15/11/2026):
   - due turni nella **stessa fascia** (es. PS mattina e Ped Urg mattina, o un reparto tutto il giorno e un turno di pomeriggio): **errore**, da correggere;
   - **notte e turno di giorno**: avviso;
   - **mattina e pomeriggio** in posti diversi (capita spesso al IV anno): **avviso leggero** (livello `info`, bordo sottile, contato a parte). Il 12h previsto dalla regola non si segnala.
2. Chi fa la **notte** non lavora né il giorno stesso né il giorno dopo.
3. **Al massimo una notte in PS a settimana** (lunedì–domenica) per persona, **salvo necessità estrema**. **[detto]** (14/10/2026) Preferenza forte (`WEIGHTS.weekNights`, `COST.weekNights`): cede solo per non lasciare un posto scoperto; avviso nel calendario se superato. Vale anche per il posto collegato (alti del sabato → notte di domenica).
4. **Smonto dopo il weekend**, **dove possibile** (preferenza, non vincolo assoluto): **[detto]**
   - chi lavora in **PS sia sabato sia domenica** non lavora il **lunedì**;
   - chi fa **OBI sia sabato sia domenica** non lavora il **lunedì** **[detto]** (06/10/2026);
   - chi fa **Ped Urg 12 ore (mattina + pomeriggio) sia sabato sia domenica** non lavora il **martedì**.
5. Riequilibrare **tipologia di turni e carico** usando lo storico multi-mese, che si azzera a novembre.
6. Le **notti** si bilanciano più degli altri turni, dentro ogni anno di corso e con lo storico dell'anno (`WEIGHTS.night`, `COST.spreadNight`). **[detto]** (16/10/2026)
7. Bilanciare anche i **giorni di weekend lavorati** (sabato/domenica), dentro ogni anno di corso. **[detto]** (29/09/2026)
8. **Blocchi Ped Urg equi**: il blocco va prima a chi ne ha fatti meno nell'anno, e chi ha il blocco riceve meno Ped Urg nei feriali. **[detto]** (29/09/2026) Lo stesso per i **weekend di OBI** del V anno (06/10/2026).
9. **Un weekend a tutti**: i posti del weekend vanno prima a chi, nel mese, è disponibile e non ha ancora lavorato un weekend, anche al posto della persona collegata al giorno prima (scambio del III anno, notte di venerdì → domenica). **[detto]** (14/10/2026) Preferenza (`WEIGHTS.weekendShare`, `WEIGHTS.linkBreak`, `COST.noWeekend`), senza avviso.
10. **In proporzione ai giorni di presenza** **[detto]** (26/12/2026): contano solo le date Dal/Al della scheda Persone, **mai ferie, indisponibilità o esami**. Per ogni giorno in cui una persona non è attiva il motore le accredita la media per giorno di presenza del suo anno di corso (mese per mese, per ogni tipo di turno, weekend, festivi, blocchi Ped Urg e weekend di OBI), così al rientro riprende al ritmo degli altri invece di recuperare. Lo stesso per i periodi in cui non copriva una tipologia di turno (escluso il turno lungo). Prima chi entrava a gennaio riceveva circa il doppio dei turni degli altri. In codice: `packages/engine/src/presence.ts` (`presenceCredit` per i mesi precedenti → `EngineInput.credit`, `monthCredit` per il mese da generare).

Chi lavora un solo giorno del weekend non ha smonto. **[assunzione]**

Un V anno che fa 12h il sabato (PS alti o OBI) può fare la notte di domenica: non è un errore. **[detto]**

---

## 7. Indisponibilità

Ogni specializzando, di qualsiasi anno, inserisce le proprie indisponibilità. **[detto]**

Notazione: **`no M`** = non disponibile la mattina, **`no P`** = non disponibile il pomeriggio, **`X`** = indisponibilità, **`F`** = ferie. **[detto]**

Aggiunti il 29/09/2026: **`no N`** = non disponibile la notte; **`solo M`**, **`solo P`**, **`solo N`** = disponibile solo in quella fascia. **[detto]**

Un valore per persona e giorno (`AbsenceKind`); le fasce escluse da ogni tipo sono in `ABSENCE_BLOCKS` (`packages/engine/src/types.ts`). Nella scheda Disponibilità si sceglie da un menu che si apre cliccando la cella.

Scheda Disponibilità (29/09/2026) **[detto]**:

- **Pennello** per inserire più giorni insieme: si sceglie un tipo (o "cancella") e si trascina sulla riga di una persona; il trascinamento resta sulla riga dove è iniziato. Con "Menu" il clic apre il menu come prima.
- **Riga "assenti" per ogni anno di corso**: per ogni giorno, quante persone di quell'anno sono assenti tutto il giorno (ferie, indisponibili, esami), più "+N" per chi è assente solo in parte. Colore: **giallo** = nessun margine, **rosso** = non bastano. Il confronto è con una stima delle persone che servono: i posti che le regole danno a quell'anno quel giorno (un 12h = una persona), più chi smonta dalla notte del giorno prima. Il dettaglio con i nomi è nel tooltip della cella.

**Limiti** (06/10/2026) **[detto]**: le indisponibilità si comunicano **entro il 15 del mese precedente**; al massimo **4 giorni di X nel weekend** (2 weekend: sabato e domenica; precisato il 06/10/2026) e **8 X nei giorni feriali** per persona nel mese. Contano solo le **X** (giorno intero): ferie e indisponibilità parziali no. Oltre il limite, o dopo la scadenza, la scheda Disponibilità mostra un **avviso** (non blocca). Valori in `ABSENCE_LIMITS` (`packages/engine/src/types.ts`).

I dati di assenza del vecchio file Excel **non si considerano**. **[detto]**

---

## 8. Parametri del mese e dell'anno

Tutto ciò che cambia da un mese all'altro è un **parametro**, non una regola: date d'esame, assenze collettive di un anno di corso, data di uscita del V anno.

**Parametri dell'anno** (es. 2026/27): primo giorno (01/11/2026), ultimo giorno (31/10/2027), data di uscita del V anno.

**Parametri del mese**: giorni d'esame per anno di corso (tutto il giorno o solo notte), altre assenze collettive, note.

### Ottobre 2026 — ultimo mese del vecchio anno (gestito in Excel, riferimento)

| Parametro | Valore |
|---|---|
| Primo giorno del mese | 01/10/2026 |
| V anno finisce | 27/10/2026 incluso (dal 28 assente) |
| V anno assente (esame) | 5 ottobre tutto il giorno; notte del 4 e del 5 |
| Altre note del file originale | 21 ottobre: esame (III/IV/V anno) |

**Errore noto nel file Excel attuale:** ho segnato il V anno assente per **l'intera giornata sia del 4 sia del 5 ottobre**. Secondo la regola detta, il 4 è assente solo la notte. **[TODO]** correggere.

**Non gestito:** l'esame del 21 ottobre (III/IV/V anno) non è ancora nei parametri. **[TODO]**

### Novembre 2026 — primo mese del nuovo anno

Parametri ancora da definire (esami, composizione dei gruppi). **[TODO]**

---

## 9. Come funziona il file Excel attuale (`Turni_Desiderate_PS.xlsx`)

Serve da riferimento per ottobre 2026 e per importare lo storico. Il workbook originale ha fogli mensili (Marzo–Settembre 2026), "Desiderate", "Ottobre 2026" (con la panoramica per medico) e "Ferie e Assenze". Ho aggiunto/riscritto:

**`Turni tutti`** — una riga per giorno (righe 4–34).

- Col A: data, generata da `PrimoGiorno` (cella B39) e si ferma a fine mese.
- Col B–D: PS mattina. B = alti (V anno), C = secondo posto alti, D = verdista. Col E–G: uguale per il pomeriggio.
- Col H: notte. Col J–K: OBI M/P. Col L: Ped Urg M. Col O: Ped Urg P (nel weekend copia L). Col P–Q: Bambi/Amb. Col R: note (smonto). Col S: suggerimenti.
- Le celle B–K si riempiono da sole con "V anno", "III anno", "Ruota comune" in base a `WEEKDAY()` e ai parametri V anno (B37 fine presenza, B38:F38 date extra).
- Menu a tendina con i nomi. Cella **rossa** se il nome scelto è assente, **arancione** se compare due volte lo stesso giorno.
- Colori: rosa = III anno, verde = supplement IV anno, giallo = supplement V anno, blu = ruota comune, grigio = weekend/da definire.
- Nessun cambio colori per i turni PS coperti dal IV anno: la colonna "Verdista" ha già un'intestazione apposta. **[detto]**

**`Suggerimenti`** — motore di calcolo, un blocco per turno del IV anno (PedU M, PedU P, OBI M lunedì, Notte gio/sab, PS Alti flex lun/mer/ven, PS Verdi flex mar/gio). Per ogni giorno assegna un punteggio a ogni medico: escluso se assente, se ha già un turno quel giorno, se è già stato suggerito quel giorno per un altro turno, se è in smonto dopo notte. Tra i disponibili sceglie chi ha meno turni di quel tipo, con una rotazione per rompere i pareggi.

**`Overview`** — conteggio turni per tipo e ferie per medico.

**`Ferie e Assenze`** — riga 1 con intestazioni "IV ANNO" (F:L), "III ANNO" (T:X, vuote) e "V ANNO" (Y:AC, vuote), pronte per uso futuro.

### Limiti dell'Excel (motivo del passaggio a web app)

- Gestisce solo il IV anno con nomi fissi: niente anagrafica, niente passaggio d'anno.
- Il motore è **greedy giorno per giorno**, senza guardare avanti: può arrivare a "nessuno disponibile" anche quando una scelta diversa nei giorni prima avrebbe evitato il buco.
- Non carica lo **storico**: bilancia solo dentro il mese.
- Lo smonto è gestito solo dopo notti di giovedì/sabato (venerdì e domenica). **Non** c'è lo smonto dopo le 12h del weekend.
- Non assegna i nomi di III e V anno. Non gestisce i 5 turni notte del V anno.
- Non distingue "M o P" con logica di alternanza alti/bassi: sceglie per fascia solo la disponibilità.
- Errore preesistente nel file originale, non mio: foglio "Giugno 2026", cella T44 dà `#VALUE!`.

---

## 10. Dubbi aperti da rivedere insieme

Risolti il 28/09/2026 (due giri): Bambi/Ambulatorio, 12h e smonto, weekend PS, storico, Spina, promozione, nomi, pool, alternanza, assenze Excel, notti V anno, vincolo III anno, ruota comune, 27 ottobre, ingressi a metà anno, regole stabili, smonto lunedì/martedì, rientri, ruota comune fuori dal bilanciamento.

Risolti il 28/09/2026 (terzo giro): posti PS feriali senza anno (ora c'è lo schema completo), V anno ai verdi lun/ven pomeriggio, ambulatorio solo gio/ven, OBI del V anno anche nel weekend.

**Organico di riferimento** (test): V anno 14, IV anno 8, III anno 6. **[detto]** (06/10/2026: il V anno sarà di 14–15 persone) Con questi numeri novembre 2026 non ha posti scoperti e la ruota comune serve solo dove la regola la prevede. Ogni giorno feriale il V anno impegna 8 persone (6 di giorno, 1 di notte, 1 in smonto).

Risolti il 28/09/2026 (quarto giro): PS del III anno nel weekend (12h alti + 12h verdi, scambio la domenica), OBI di fine ottobre solo al IV anno.

Risolto il 29/09/2026: le "5 notti" del V anno sono **5 notti a settimana** coperte dal gruppo (dom, lun, mar, mer, ven), non un tetto per persona. **Superato il 06/10/2026**: ora il V anno copre tutte le notti.

Risolti il 06/10/2026: autonomo del V anno anche nel weekend; OBI del weekend alla stessa persona con smonto il lunedì; OBI del lunedì al V anno; secondo posto di notte lun–ven resta a mano; Ped Urg mattina del III anno resta; avvisi (non blocchi) per limiti e scadenza delle indisponibilità; reparti facoltativi solo lun–ven, tutto il giorno, fuori dal bilanciamento; alti opzionale tolto.

Cambiato il 14/10/2026: nel weekend precedenza a chi nel mese non ha ancora lavorato un weekend.

Cambiato il 14/10/2026: al massimo una notte a settimana per persona, salvo necessità.

Cambiato il 14/10/2026: il venerdì pomeriggio il secondo posto agli alti è del V anno (prima era scoperto).

Cambiati il 10/10/2026: niente autonomo nel weekend; notti con ruota comune lun/mer/ven e IV anno mar/gio; notti del weekend in un ciclo continuo di 4 weekend (V + IV, IV + RC, V + IV, V + RC); nei weekend IV + RC il V anno degli alti del sabato non fa la notte di domenica; super festivi solo V + IV; esclusione personale dall'OBI.

Cambiato l'11/11/2026: festivi infrasettimanali con lo schema del sabato (vedi "Festivi").

Cambiato l'01/12/2026, dal 1° gennaio al 30 aprile 2027: notti di martedì e giovedì IV + IV (il secondo se libero, altrimenti ruota comune; 04/12/2026); venerdì notte al IV anno a settimane alterne sul ciclo dei weekend (vedi "Notti").

Aperti: nessuno. Restano le assunzioni marcate **[assunzione]** nel documento (es. chi lavora un solo giorno del weekend non ha smonto; chi esce resta in archivio; entra un nuovo III anno a novembre).

---

## 11. Funzionalità desiderate per la web app

Priorità suggerita:

1. **Motore di assegnazione come codice puro** (TypeScript, senza dipendenze dall'interfaccia, con test): regole per anno di corso, vincoli, indisponibilità, storico. Deve poter girare **nel browser**, così l'hosting gratuito non pesa sul calcolo.
2. **Anagrafica persone** gestibile da schermata: nome, anno di corso, periodo di attività (ingresso/uscita in qualsiasi momento), interesse per Bambi. Nomi modificabili in ogni momento.
3. **Tabella della composizione corrente**: chi c'è oggi in III, IV e V anno.
4. **Gestione anno di specializzazione**: apertura del nuovo anno a novembre con promozione automatica III → IV → V, uscita del V anno il 27 ottobre, azzeramento dello storico, archivio degli usciti.
5. Inserimento disponibilità da parte di **ogni specializzando** (griglia mese × fascia; tipo X/F/noM/noP).
6. Calendario mensile con suggerimenti per tutti gli anni, modifica manuale, avvisi (assente, doppio turno, smonto violato, nessuno disponibile).
7. Panoramica per medico (turni per tipo, ferie, storico) e riequilibrio.
8. Parametri dell'anno e del mese (uscita V anno, date d'esame, assenze collettive).
9. Esporta in Excel/PDF per l'ospedale.
10. Login con ruoli: chi modifica e chi consulta.

---

## 12. Modello dati proposto (bozza)

```
academic_years  id, label ("2026/27"), start_date (2026-11-01), end_date (2027-10-31), v_anno_last_day
doctors         id, name, bambi_interest (bool)               -- nessuna eccezione personale sulle regole
enrollments     doctor_id, academic_year_id, year (3|4|5), active_from, active_to
                -- una riga per persona per anno: gestisce promozione, ingressi e uscite a metà anno
availability    id, doctor_id, date, slot (M|P|N), kind (X|F|noM|noP)
month_params    month (YYYY-MM), exam_dates[] (per anno di corso, giorno intero o solo notte), notes
assignments     id, date, slot_type, doctor_id | "RUOTA_COMUNE", source (manual|suggested)
history         doctor_id, academic_year_id, month, slot_type, count   -- si azzera a ogni nuovo anno (novembre)
```

L'anno di corso di una persona in una certa data si ricava da `enrollments`, non è un campo fisso della persona.

---

## 13. Dove pubblicarlo gratis

Verificato a fine settembre 2026 su fonti pubbliche. I piani cambiano spesso: ricontrolla prima di decidere.

**Frontend (pagine statiche)**

- **Cloudflare Pages** — consigliato. Piano free: richieste a file statici illimitate, 500 build/mese. Le funzioni lato server consumano la quota Workers (100.000 richieste/giorno, 10 ms CPU): non servono se il calcolo gira nel browser.
- **GitHub Pages** — sul piano Free funziona solo con **repository pubblici** e il sito è comunque pubblico; il controllo d'accesso privato richiede Enterprise Cloud. Poiché il repo conterrà codice e non dati, va bene per il frontend, ma **non** per nomi e assenze reali nel repo.
- **Vercel Hobby** — gratis ma solo per uso personale e non commerciale. Uno strumento di lavoro per un ospedale è una zona grigia: meglio evitarlo.

**Dati + login**

- **Supabase (free)** — Postgres + Auth incluso. 500 MB DB, 50.000 utenti attivi/mese, 2 progetti. **Limite chiave: i progetti gratuiti vengono messi in pausa dopo 7 giorni di inattività.** Basta qualche richiesta al giorno al database per evitarlo; un job schedulato (GitHub Actions ogni 2–3 giorni) risolve.
- **Cloudflare D1 (free)** — SQLite gestito, 5 milioni di righe lette/giorno, 100.000 scritte/giorno, 5 GB. Da 1 settembre 2026 le query falliscono se si supera il limite giornaliero. Non va in pausa. Il login però va costruito o preso da un altro servizio.

**Proposta di partenza (semplice)**

1. Frontend statico (Vite + React o SvelteKit statico) su Cloudflare Pages.
2. Supabase per database e login (link via email), con job di keepalive.
3. Motore di assegnazione come pacchetto TypeScript testato, eseguito nel browser.
4. Repo `medtools` **privato** o, se pubblico, **senza** nomi/assenze reali: solo codice e dati di esempio.

**Privacy:** nomi di colleghi e loro assenze sono dati personali. Non pubblicarli in un sito senza login e non committarli in un repo pubblico.

---

## 14. Struttura repo suggerita

```
medtools/
  CLAUDE.md                 # questo file
  packages/engine/          # motore regole (TS puro) + test
  apps/web/                 # interfaccia
  data/example/             # dati finti per test
  data/legacy/              # Excel originale (solo se il repo è privato)
  docs/regole.md            # regole in forma testabile
```

### Stato (prototipo, 28/09/2026)

- `packages/engine`: motore TS con test (`npm test`). Regole in `src/rules.ts` (`buildDemand`), assegnazione in `src/engine.ts` (`suggestMonth`, `validate`).
  - **Come assegna** (29/09/2026): (1) decide prima i blocchi (`planBlock`): per ogni venerdì il **blocco Ped Urg** (ven P → sab 12h → dom 12h → lun M) e per ogni sabato l'**OBI del weekend** (sab + dom), a chi ne ha fatti meno nell'anno (storico in `extraHistory`: `blocks`, `obiWeekends`), fermandosi al primo giorno in cui la persona non è disponibile; (2) poi giorno per giorno, prima i posti collegati al giorno prima, poi quelli con meno candidati; (3) per ogni posto sceglie il punteggio più basso (`WEIGHTS`: turni dello stesso tipo, totale, **giorni di weekend** per i posti di sab/dom, smonto, disponibilità nel blocco); (4) ripete **`RUNS` = 200** tentativi e tiene quello con il costo più basso (`COST`: buchi, smonti, blocchi spezzati, varianza per anno di corso su totale, weekend e ogni tipo).
  - Giorni di weekend e blocchi dei mesi precedenti: `countExtras` → `extraHistory` (in `apps/web/src/store.ts`, `engineInput`).
  - Prestazioni: `addDays`, `weekday` e `yearOf` sono memorizzati (cache); 200 tentativi ≈ 3 s nel browser.
  - Ogni clic su "Genera suggerimenti" usa un seme casuale diverso: il risultato cambia ma resta ugualmente equilibrato.
- Scheda **Regole** (`apps/web/src/views/RulesView.tsx`): mostra a tutti le regole seguite dal motore. La tabella "chi copre ogni posto" è generata da `buildDemand` su una settimana tipo (con e senza V anno); vincoli da `yearCanCover`, indisponibilità da `ABSENCE_INFO`/`ABSENCE_BLOCKS`, pesi da `WEIGHTS`/`COST`/`RUNS`. Se cambiano le regole nel motore, la pagina si aggiorna da sola; i testi descrittivi (elenchi puntati) vanno invece aggiornati a mano.
- `apps/web`: Vite + React. **Dati condivisi** tra tutti gli utenti su **Cloudflare D1** (database `medtools`), letti e scritti da Pages Functions in `apps/web/functions/api/` (`GET/POST /api/data`).
  - I dati sono spezzati in record chiave → JSON (una persona, un'iscrizione, un'assenza, una cella del calendario, un nome della ruota comune): ogni modifica invia solo i record cambiati, l'ultima scrittura vince record per record. Più persone possono lavorare insieme (es. Disponibilità) senza sovrascriversi. Codice in `apps/web/src/sync.ts`; schema in `apps/web/migrations/`.
  - Le modifiche degli altri arrivano con un controllo ogni 8 secondi, solo mentre la pagina è aperta e visibile.
  - **Cronologia modifiche** (02/10/2026, riscritta il 04/12/2026 **[detto]**): ogni scrittura finisce anche in `kv_log` (migrazione `0002_log.sql`). La scheda **Impostazioni** (prima "Parametri") ha un'unica lista "Cronologia modifiche" con **tutte** le modifiche, generazioni del calendario comprese (l'elenco separato "Turni generati" è stato tolto): una riga per sessione (scritture della stessa persona a meno di 5 minuti l'una dall'altra), descritta a parole (es. "Calendario gennaio 2027: generato da …", "3 celle a mano (5, 12 gen)", "Disponibilità gennaio 2027: Rossi (3–9 gen)", "Persone: …"), con filtri per area (Calendario, Disponibilità, Persone, Altro), mese e persona. **Dettagli** mostra prima/dopo (barrato = prima): griglia giorni × posti per il calendario, griglia persone × giorni per le disponibilità, elenco per il resto; bordo tratteggiato = cambiato di nuovo dopo. Per ogni sessione: **Annulla solo questa** **[detto]** rimette com'erano solo i record di quella sessione; se alcuni sono stati cambiati di nuovo dopo chiede se sovrascriverli o lasciarli (nota `undo:<from>-<to>`); **Torna a prima** riporta **tutti** i dati a com'erano subito prima della sessione (nota `restore:<ms>`). Ripristini e annullamenti sono scritture normali (arrivano a tutti, finiscono in cronologia, si possono annullare) e, come prima, non richiedono l'admin né rispettano il blocco del mese. La lista si carica a finestre di 14 giorni ("Mostra modifiche più vecchie", fino a 90 giorni) per non consumare il limite di righe lette di D1; i dettagli si caricano solo all'apertura. **Limite di D1** (15/12/2026): molti "Annulla solo questa" di fila hanno superato i 5 milioni di righe lette al giorno, perché ogni chiamata scorreva tutta `kv_log`. Ora (migrazione `0004_sessions.sql`) la lista legge il riassunto `kv_sessions` (una riga per istante e ambito, scritta da `writeOps`/`summarize` in `functions/api/data.ts`), l'inizio della cronologia usa l'indice `kv_log_note`, "Torna a prima" legge solo i record scritti dopo quell'istante. Query più costose: `npx wrangler d1 insights medtools --sort-by=reads`. Prima della migrazione non c'è cronologia. API in `apps/web/functions/api/history.ts` (riassunto per istante e ambito calcolato in SQL; dettaglio `?from=&to=`; POST `at` o `undo`), interfaccia in `apps/web/src/views/HistoryPanel.tsx`. Rete di sicurezza in più: D1 Time Travel (`npx wrangler d1 time-travel restore medtools --timestamp=...`), che ripristina l'intero database.
  - **Accesso con password condivisa** tra gli specializzandi. **[detto]** La password è un secret del progetto Pages (`npx wrangler pages secret put APP_PASSWORD --project-name medtools`), mai nel codice. Il login crea un cookie di sessione firmato valido 30 giorni; cambiando la password si scollegano tutti. Senza password impostata le API rispondono 503. Codice in `apps/web/functions/api/_auth.ts`.
  - **Password admin** (16/10/2026) **[detto]**, data solo ad alcuni: serve per **generare, togliere o svuotare** il calendario e per cambiare le **disponibilità di un mese dopo la scadenza** (il 15 del mese precedente, `absenceDeadline`). È il secret `ADMIN_PASSWORD` del progetto Pages; chi la inserisce resta admin 30 giorni su quel browser (cookie `mt_admin`, "esci da admin" nell'intestazione). Il server la ricontrolla a ogni scrittura (`adminOnly` in `functions/api/data.ts`: turni `suggested` e assenze dopo la scadenza, ora italiana) e risponde 403; l'app allora scarta la modifica e ricarica i dati. Codice in `apps/web/src/admin.tsx` e `functions/api/admin.ts`. Ripristini e annullamenti dalla cronologia non richiedono l'admin.
  - **Blocca turni** (16/10/2026) **[detto]**: pulsante nel Calendario, con la password admin. Il mese bloccato non si modifica più (celle, nomi della ruota comune, genera/togli/svuota) finché un admin non preme "Sblocca turni". Record `lock:YYYY-MM` (`lockedMonths` in `AppData`); il server rifiuta le scritture del calendario di un mese bloccato senza admin.
  - **Chi genera i turni** (16/10/2026) **[detto]**: "Genera suggerimenti" chiede il nome di chi genera, proponendo quello del login (01/12/2026); il nome compare nella cronologia modifiche della scheda Impostazioni ("generato da …"; fino al 04/12/2026 c'era un elenco "Turni generati" a parte). Record `gen:YYYY-MM|ms` (`generations` in `AppData`), scrivibili solo dall'admin.
  - **Login con nome** (01/12/2026) **[detto]**: al login si scrive anche il **nome** (testo libero, anche chi non è nella scheda Persone), ricordato nel browser (`medtools:loginName`) e proposto dal gestore password. Il nome sta nel cookie di sessione firmato (`exp.nome.firma`, valido **365 giorni**: si resta collegati sul dispositivo); le vecchie sessioni senza nome non valgono più. Il server lo registra su ogni scrittura (`kv.by`, `kv_log.who`, migrazione `0003_who.sql`). Si vede in Impostazioni → Cronologia modifiche (sessioni raggruppate per persona, filtro per persona), nel tooltip delle celle del Calendario ("Ultima modifica: nome, data") e nell'intestazione accanto a "Esci". È il nome predefinito per "Genera suggerimenti" e Segnalazioni. Il nome è dichiarato da chi entra: traccia, non identifica con certezza.
  - Limiti accettati: se la password circola fuori dal gruppo va cambiata.
  - Sviluppo locale: `npx wrangler pages dev dist` in `apps/web`, con `DEV_NO_AUTH=1` in `apps/web/.dev.vars` (non committato).
- Pubblicato su Cloudflare Pages, progetto `medtools`: https://medtools.pages.dev. Deploy: `npm run deploy` (richiede `wrangler login`). Node.js su Windows: `C:\Program Files\nodejs`.
- Assunzioni del prototipo, da rivedere insieme (sono in `buildDemand`):
  - la ruota comune solo come ripiego per le notti lun–ven;
  - lo scambio alti/verdi del III anno la domenica è una preferenza, non un vincolo;
- Export Excel (`apps/web/src/exportExcel.ts`, libreria ExcelJS caricata solo al clic): foglio "Turni" formattato per la stampa (A4 orizzontale, colori per anno, legenda) e foglio "Riepilogo" con i turni per persona.
- Calendario, **sostituzioni** (02/10/2026) **[detto]**: in ogni cella si può mettere a mano chiunque, di qualsiasi anno; con "✎ Altro nome…" si scrive un nome. Se corrisponde (senza maiuscole/accenti, o unico nome che lo contiene, con conferma) a una persona della scheda Persone diventa quella persona e **conta** in Panoramica e nel bilanciamento; altrimenti si salva come nome esterno (`EXTERNAL` + nome, `isPerson` in `packages/engine/src/types.ts`): si vede e si esporta, ma non si conta né si controlla. Un III anno messo a mano dove la regola non lo prevede (OBI, Ped Urg pomeriggio) dà un avviso, non un errore.
- Calendario, **"I miei turni"** (02/10/2026): riquadro sopra la griglia con "Io sono: [nome]" (salvato solo nel browser, `localStorage` `medtools:me`). Mostra i turni del mese di quella persona in sequenza con le frecce (M+P dello stesso tipo = "12h"), con "Copia" per incollarla come testo **[detto]**, i totali per tipo (da `summary.ts`, come la Panoramica), le assenze e un export `.ics` (eventi di tutto il giorno: gli orari dei turni non sono nell'app). Nella griglia le sue celle e i suoi giorni sono evidenziati. Codice in `apps/web/src/views/MyShifts.tsx`.
  Il riquadro ha uno sfondo azzurro e tre righe: **Giorni con i miei turni**, **Sommario per tipologia turni**, **Le mie assenze**. **[detto]** (03/10/2026)
- Grafica (03/10/2026): **oggi** evidenziato (pallino nel Calendario, colonna in Disponibilità); sopra la griglia, **elenco di errori e avvisi** che porta alla cella con un clic; sul telefono la tabella scorre nel suo riquadro, così intestazione e giorni restano fissi. Caratteri, angoli e ombre usano le variabili in `:root` di `apps/web/src/styles.css` (`--fs-*`, `--radius*`, `--shadow*`): usare quelle invece di numeri nuovi.
- **Mese all'apertura** (01/12/2026) **[detto]**: tutte le schede si aprono sul **mese di oggi** (o il più vicino tra i mesi gestiti), `defaultMonth` in `apps/web/src/format.ts`.
- **Elenco di errori e avvisi** (15/11/2026) **[detto]**: una **riga per problema**, non per cella (campo `group` di `Warning`: per default persona + giorno; doppio turno, 12h diviso ecc. hanno il loro), con tutte le celle coinvolte che lampeggiano al clic. Ordine: errori, scoperti, avvisi, avvisi leggeri, poi per giorno. Filtri per livello, "solo i miei" (con "Io sono") e per **tipo di problema** con il conteggio (il tipo è il messaggio senza i dettagli dopo ":" o "("). "Non disponibile" dice cosa ha segnato la persona in Disponibilità o se è un esame. Il **12h diviso a mano** tra due persone è un avviso (errore solo se viene dal motore). Nel menu della cella chi è già in turno quel giorno è segnato ("⚠ già in …" se nella stessa fascia, "⚠ smonto notte", "anche …" se in un'altra fascia) e messo in fondo al suo anno.
- **Segnalazioni** (27/11/2026) **[detto]**: scheda dove ognuno manda errori (🐞) o suggerimenti (💡) sullo strumento, con la parte dell'app a cui si riferiscono; in alto la spiegazione d'uso. L'elenco è **visibile a tutti** (dietro il login), con "+1 anche io" (record separati `fbvote:<id>|<nome>`) e filtri Aperte / Fatte / Non si fanno. Chi scrive (stesso nome, salvato nel browser in `medtools:fbName`) può modificare o cancellare finché è aperta; **solo l'admin** segna **✓ Fatta**, **Non si fa** (con motivo), riapre, aggiunge una nota o cancella quelle chiuse: il server lo ricontrolla (`feedbackAdminOnly` in `functions/api/data.ts`). Record `fb:<id>` (`feedback` in `AppData`); il numero delle aperte è sulla linguetta. Codice in `apps/web/src/views/FeedbackView.tsx`. Per lavorarci con Claude: leggere le aperte dal database (`npx wrangler d1 execute medtools --remote --command "SELECT v FROM kv WHERE k LIKE 'fb:%' AND v IS NOT NULL"`).
- **Importa da Excel** (02/12/2026) **[detto]**: pulsante nel Calendario, solo admin, per riportare nell'app le modifiche fatte sul file di "Esporta Excel" e tenere aggiornato il bilanciamento. Legge il foglio "Turni": colonne riconosciute dalle **intestazioni** (reparto → fascia → posto, non dalla posizione), giorni dal numero nella colonna "Giorno". Prima di applicare mostra un'**anteprima** con le celle che cambiano (confronto sul testo esportato, `calendarCell`) e i **nomi da controllare**: nome esatto della scheda Persone = quella persona; nome parziale con una sola persona attiva = proposta; nel secondo posto di notte dove c'è la ruota comune = ruota comune con quel nome; altrimenti nome esterno (non conta). Prima del confronto si tolgono le note tra parentesi e "nessuno", "-", "—" valgono come cella vuota; **"Nome (dalle 12)"** in un posto PS di giorno = **PS turno lungo** (la cella d'origine resta vuota) **[detto]** (02/12/2026), per i file esportati prima della colonna "Turno lungo". Le celle cambiate diventano **manuali**; colonne e giorni assenti dal file restano come sono; opzione (attiva di default) per **bloccare il mese** dopo l'import. Si annulla da Impostazioni → Cronologia modifiche ("Annulla solo questa"). Codice in `apps/web/src/importExcel.ts` (`parseWorkbook`, `diff`, `applyImport`) e `apps/web/src/views/ImportDialog.tsx`.
- **Calendario compatto** (02/12/2026) **[detto]**: unica vista (vista estesa e interruttore tolti), per vedere tutto il mese in una schermata. Celle strette con il solo nome (il menu a tendina è trasparente sopra la cella), righe da 20 px, intestazioni su più righe, colonna del giorno stretta; **colonne facoltative sempre visibili** **[detto]**; colonna **"Liberi" espandibile** **[detto]**: chiusa mostra quanti sono liberi per anno (V · IV · III, 0 in rosso; nomi nel tooltip), con un clic sull'intestazione o su un numero si apre con tutti i nomi **su una sola riga** per giorno, colorati per anno, con le lettere delle fasce solo se non è libero tutto il giorno (`medtools:calFreeOpen`). "I miei turni" si apre da solo solo se è scelto "Io sono". Stili `.cal.compact` in `styles.css`.
- Calendario: le celle vuote hanno già il colore dell'anno previsto dalla regola; quando si assegna una persona prendono il colore del suo anno.
- Panoramica (e foglio "Riepilogo" dell'Excel): colonne per tipo di turno; in PS mattina e pomeriggio sono **equivalenti** e si contano insieme (restano separati alti, verdi, autonomo e notte) **[detto]**; OBI e Ped Urg in un'unica colonna ciascuno (mattina + pomeriggio) **[detto]**; colonne dei reparti facoltativi (fuori dal totale); più Totale (**Turni**, senza Bambi e reparti, e **Proporz.** (26/12/2026) **[detto]**: totale × giorni del periodo / giorni di presenza secondo le date Dal/Al, per chi va via e rientra; ferie e indisponibilità non riducono i giorni **[detto]**; `scaled` in `summary.ts`; dopo "Al" la colonna **Presenza (giorni)**, es. 6 / 31, per interpretarlo **[detto]**), Sab/dom: **Giorni** (giorni di sab/dom lavorati, non weekend) e **Weekend** (weekend distinti, anche una sola giornata) **[detto]** (06/10/2026) e Assenze. Un turno da 12h conta come **due turni**. **[detto]** Interruttore Mese / Anno fino al mese scelto; righe raggruppate per anno di corso con la media; celle colorate se lo scarto dalla media del proprio anno è di almeno 1 turno; strisce diagonali (come nel Calendario) per i turni non previsti per quell'anno **[detto]** (06/10/2026). Colonne e conteggi in `apps/web/src/summary.ts`.

---

## Fonti (hosting)

- Cloudflare Pages Functions pricing: https://developers.cloudflare.com/pages/functions/pricing/
- Cloudflare Pages free tier 2026 (verificato ago 2026): https://dev.to/david_viejo_4d48fdfa7cfff/cloudflare-pages-free-tier-limits-pricing-2026-1f8f
- Cloudflare D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare D1 enforcement 1/9/2026: https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/
- Supabase pricing: https://supabase.com/pricing
- Supabase project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- GitHub piani e Pages privati: https://docs.github.com/get-started/learning-about-github/githubs-products
- Vercel fair use (Hobby non commerciale): https://vercel.com/docs/limits/fair-use-guidelines
