# Czy to arXiv czy to LLM? 🎄

Gra na Wigilię IDEAS. Gracze na telefonach zgadują, czy tytuł pracy o AI jest prawdziwy (arXiv), czy wymyślił go model językowy.

## Widoki

| Adres     | Dla kogo                    | Co robi |
|-----------|-----------------------------|---------|
| `/screen` | rzutnik lub TV              | kod QR, tytuły, odliczanie, odsłonięcie odpowiedzi, ranking, podium |
| `/play`   | gracze (link z kodu QR)     | wpisanie nicka i głosowanie REAL / FAKE |
| `/host`   | prowadzący (np. na telefonie) | ustawienia, start, „dalej”, podgląd poprawnej odpowiedzi, usuwanie graczy |

Panel `/host` jest chroniony PIN-em ze zmiennej `ADMIN_PIN`.

## Zasady punktacji

- Trafienie daje 100 pkt plus do 50 pkt za szybkość.
- Seria 3 trafień z rzędu daje mnożnik ×1,5, a seria 5+ daje ×2.
- Runda z pracą kogoś z IDEAS liczy się podwójnie (×2). Po odsłonięciu wyświetlają się nazwiska.
- Trudność rośnie z każdą rundą: najpierw klasyki z dziesiątkami tysięcy cytowań, potem mniej znane prace, a na końcu świeże tytuły z arXiv i podchwytliwe fejki.

Tryby gry:
- **Real / Fake:** jeden tytuł na rundę.
- **Wskaż fake:** kilka tytułów, z których dokładnie jeden jest zmyślony, a gracz zawsze wskazuje fake. Liczba tytułów rośnie z etapem gry: 2, potem 3, 4 i na końcu 5. Punkty bazowe to odpowiednio 100, 150, 200 i 250.
- **Mieszany:** co trzecia runda to „wskaż fake”, a przy 6+ rundach ostatnia runda jest finałem z 5 tytułami.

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

Plik `data/questions.json` zawiera 360 pozycji:

| Rodzaj (`kind`) | Liczba | Skąd |
|---|---|---|
| `famous` | 97 | klasyki AI, liczba cytowań z OpenAlex |
| `arxiv`  | 56 | świeże tytuły z arXiv (cs.AI / LG / CL / CV, listopad 2026) |
| `ideas`  | 99 | prace liderów i zespołów IDEAS (OpenAlex + baza POL-on) |
| `fake`   | 108 | tytuły wymyślone przez LLM, sprawdzone, że nie istnieją |

Każda pozycja ma `tier` (1 = łatwe, 3 = trudne). Prace IDEAS mają pole `ideas` z osobami, których nazwiska pojawiają się po odsłonięciu. Plik można dowolnie edytować: dopisać tytuły, poprawić nazwiska albo usunąć pozycję.
