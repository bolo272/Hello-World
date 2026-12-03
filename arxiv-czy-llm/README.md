# Czy to arXiv czy to LLM? 🎄

Gra na Wigilię IDEAS. Gracze na telefonach szukają jedynego tytułu pracy o AI, który wymyślił model językowy. Reszta jest prawdziwa, prosto z arXiv.

## Jak grać (same telefony, bez rzutnika i laptopa)

1. Prowadzący otwiera na swoim telefonie `…/host` i wpisuje PIN (`ADMIN_PIN`). Panel od razu pokazuje **kod QR** do zeskanowania oraz przyciski „Udostępnij link” i „Kopiuj link”.
2. Gracze skanują kod (albo klikają link), wpisują nick i czekają w poczekalni. Każdy telefon gracza też pokazuje kod QR, więc mogą zapraszać kolejnych.
3. Prowadzący stuka **▶ Start gry**. Domyślnie działa **autopilot**: plansza, odpowiedź, ranking i kolejna plansza przechodzą same, a przycisk w panelu pozwala przyspieszyć. W trakcie panel pokazuje tytuły z oznaczonym fejkiem, licznik odpowiedzi, wynik rundy i top 5. Przycisk „Pokaż kod QR dla spóźnionych” wpuszcza kolejnych graczy w trakcie gry.
4. Gracze widzą wszystko na telefonach: planszę, odliczanie, rozkład głosów, ranking, podium i statystyki wieczoru. Po statystykach prowadzący może kliknąć „Zagraj jeszcze raz”.
5. **⏸ Pauza** w panelu prowadzącego zatrzymuje grę w dowolnym momencie (np. gdy rozkręci się dyskusja). Zegar pytania stoi, odpowiedzi są wstrzymane, autopilot czeka, a gracze widzą „⏸ Pauza”. **▶ Wznów** rusza od miejsca, w którym gra stanęła, a punkty za szybkość nie uwzględniają czasu pauzy.

## Widoki

| Adres     | Dla kogo | Co robi |
|-----------|----------|---------|
| `/play`   | gracze (link z kodu QR) | cała gra na telefonie |
| `/host`   | prowadzący (telefon, PIN) | kod QR, start, „dalej”, autopilot, podgląd odpowiedzi, ranking, usuwanie graczy |
| `/screen` | opcjonalnie: rzutnik lub TV | duży ekran z kodem QR, planszami, rankingiem, podium i statystykami |

## Zasady punktacji

- Trafienie daje 100 pkt plus do 50 pkt za szybkość.
- Seria 3 trafień z rzędu daje mnożnik ×1,5, a seria 5+ daje ×2.
- Trudność rośnie z każdą rundą: najpierw słynne prace z tysiącami cytowań, potem mniej znane, a na końcu prawdziwe absurdy z zakamarków arXiv i podchwytliwe fejki.
- Po odsłonięciu ekran pokazuje prawdziwy tytuł, który najwięcej osób wzięło za fake.

Każda runda to plansza „wskaż fake”: kilka tytułów, z których dokładnie jeden jest zmyślony, a gracz zawsze wskazuje fake. Liczba tytułów rośnie z etapem gry, maksymalnie do 4:

| Etap | Tytułów | Punkty bazowe |
|---|---|---|
| pierwsza połowa gry | 2 | 100 |
| druga połowa | 3 | 150 |
| końcówka (ostatnie ~15% plansz) | 4 | 200 |

Czas ustawiony w panelu dotyczy planszy z 2 tytułami. Każdy dodatkowy tytuł dodaje 5 s.

## Przerwy „🧠 Zgadnij!”

Przy przejściu z 2 na 3 tytuły i z 3 na 4 gra robi przerwę z ciekawostkami o arXiv i IDEAS. Domyślnie są 2 ciekawostki na przerwę; w panelu można ustawić od 0 do 4. Każda ciekawostka to pytanie z 3 odpowiedziami (15 s), a potem odsłonięcie z rozkładem głosów i wyjaśnieniem. **Za ciekawostki nie ma punktów.** Pauza i autopilot działają tak samo jak przy planszach.

Pytania są w `data/facts.json` (pola: `q`, `options`, `correct`, `fact`, `source`) i można je dowolnie edytować. Liczby z arXiv i OpenAlex pobrano 3.12.2026.

## Przebieg i sterowanie

Grą steruje się z panelu `/host` jednym dużym przyciskiem: start, odsłonięcie, ranking, następna plansza, a po podium statystyki. Pytanie odsłania się samo, gdy minie czas albo wszyscy odpowiedzą. Opcja **Autopilot** (domyślnie włączona) przełącza ekrany automatycznie: odsłonięcie trwa 9 s, ranking 6 s, a podium 15 s, po czym pojawiają się statystyki.

Po podium wyświetlają się **statystyki wieczoru**:
- najłatwiejszy fake,
- najlepiej udający fake,
- najbardziej podejrzany prawdziwy tytuł,
- najbardziej niejednoznaczna plansza (tylko plansze z 3+ tytułami),
- najdłuższa seria,
- najszybszy refleks.

Każdy gracz widzi na telefonie swoje statystyki i statystyki całej grupy.

## Dźwięk

Dźwięki są generowane w przeglądarce, bez plików audio: start rundy, tykanie w ostatnich 5 s, stempel przy odsłonięciu, ranking, fanfary na podium oraz kliknięcia i trafienia na telefonie.

Przeglądarka wymaga jednego kliknięcia, zanim zagra dźwięk, więc na ekranie `/screen` jest czerwony przycisk „Kliknij, aby włączyć dźwięk”. Później ten sam przycisk (🔊/🔇) wycisza dźwięk. Gracze mają przycisk wyciszenia w rogu telefonu.

## Hosting na Render (darmowy, bez admina na laptopie)

1. Wejdź na <https://render.com>, zaloguj się przez GitHub.
2. Wybierz **New → Blueprint** i wskaż to repozytorium. Render sam wczyta `render.yaml`.
3. Ustaw `ADMIN_PIN` (np. 4 cyfry) i zatwierdź. Po ~2 min gra działa pod adresem `https://arxiv-czy-llm-xxxx.onrender.com`.

Darmowa instancja usypia się po 15 min bezczynności, a pierwsze wejście ją budzi (~1 min). **Otwórz `/screen` 5 minut przed grą.** Stan gry jest trzymany w pamięci, więc nie restartuj serwisu w trakcie.

## Uruchomienie lokalne

```bash
cd arxiv-czy-llm
npm install
ADMIN_PIN=1234 npm start   # http://localhost:3000/screen
```

## Baza pytań

Plik `data/questions.json` zawiera 956 pozycji. Absurd jest celowy po obu stronach: prawdziwe tytuły są dziwne, a fejki równie dziwne.

| Rodzaj (`kind`) | Liczba | Skąd |
|---|---|---|
| `absurd` | 651 | prawdziwe tytuły o absurdalnym brzmieniu: przeszukanie arXiv po ~150 wzorcach („all you need”, „strikes back”, „secretly”, zwierzęta, jedzenie, popkultura…) oraz lista zweryfikowana w OpenAlex |
| `famous` | 68 | słynne prace z tysiącami cytowań, na rozgrzewkę |
| `arxiv`  | 23 | świeże, dziwne tytuły z arXiv (listopad 2026) |
| `fake`   | 214 | tytuły wymyślone przez LLM, każdy sprawdzony w OpenAlex i arXiv, że nie istnieje |

Każda pozycja ma `tier` (1 = łatwe, 3 = trudne), wyliczony głównie z liczby cytowań. Plik można dowolnie edytować: dopisać tytuły albo usunąć pozycje.
