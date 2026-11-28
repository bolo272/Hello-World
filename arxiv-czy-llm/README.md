# Czy to arXiv czy to LLM? 🎄

Gra na Wigilię IDEAS. Gracze na telefonach szukają jedynego tytułu pracy o AI, który wymyślił model językowy. Reszta jest prawdziwa, prosto z arXiv.

## Widoki

| Adres     | Dla kogo                    | Co robi |
|-----------|-----------------------------|---------|
| `/screen` | rzutnik lub TV              | kod QR, plansze z tytułami, odliczanie, odsłonięcie odpowiedzi, ranking, podium |
| `/play`   | gracze (link z kodu QR)     | wpisanie nicka i wskazanie fejka |
| `/host`   | prowadzący (np. na telefonie) | ustawienia, start, „dalej”, podgląd poprawnej odpowiedzi, usuwanie graczy |

Panel `/host` jest chroniony PIN-em ze zmiennej `ADMIN_PIN`.

## Zasady punktacji

- Trafienie daje 100 pkt plus do 50 pkt za szybkość.
- Seria 3 trafień z rzędu daje mnożnik ×1,5, a seria 5+ daje ×2.
- Trudność rośnie z każdą rundą: najpierw słynne prace z tysiącami cytowań, potem mniej znane, a na końcu prawdziwe absurdy z zakamarków arXiv i podchwytliwe fejki.
- Po odsłonięciu ekran pokazuje prawdziwy tytuł, który najwięcej osób wzięło za fake.

Każda runda to plansza „wskaż fake”: kilka tytułów, z których dokładnie jeden jest zmyślony, a gracz zawsze wskazuje fake. Liczba tytułów rośnie z etapem gry:

| Etap | Tytułów | Punkty bazowe |
|---|---|---|
| początek | 2 | 100 |
| środek | 3 | 150 |
| późniejszy | 4 | 200 |
| finał | 5 | 250 |

Czas ustawiony w panelu dotyczy planszy z 2 tytułami. Każdy dodatkowy tytuł dodaje 5 s.

## Przebieg i sterowanie

Grą steruje się z panelu `/host` jednym dużym przyciskiem: start, odsłonięcie, ranking, następne pytanie, a po podium statystyki. Pytanie odsłania się samo, gdy minie czas albo wszyscy odpowiedzą. Opcja **Autopilot** przełącza ekrany automatycznie: odsłonięcie trwa 9 s, ranking 6 s, a podium 15 s, po czym pojawiają się statystyki.

Po podium wyświetlają się **statystyki wieczoru**:
- najłatwiejszy fake,
- najlepiej udający fake,
- najbardziej podejrzany prawdziwy tytuł,
- najbardziej niejednoznaczna plansza (tylko plansze z 3+ tytułami),
- najdłuższa seria,
- najszybszy refleks.

Każdy gracz widzi też swoje statystyki na telefonie.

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
