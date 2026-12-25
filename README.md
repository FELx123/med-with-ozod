# MedPulse — tibbiy testlar

MedPulse — Telegram Mini App ichida ham, oddiy brauzerda ham ishlaydigan, mustaqil statik tibbiy o‘quv platformasi. Interfeys O‘zbek, Rus va Ingliz tillarida; barcha profil va progress ma’lumotlari shu qurilmaning `localStorage` xotirasida saqlanadi. Server yoki pullik API talab qilinmaydi.

> **Eslatma:** bu loyiha o‘quv maqsadida. Savollar tibbiy tashxis yoki davolash bo‘yicha maslahat hisoblanmaydi.

## Ishga tushirish

GitHub Pages’da `Settings → Pages → Build and deployment → Source: GitHub Actions` ni tanlang. `main` branch’ga push qilinganda workflow saytni avtomatik deploy qiladi. Birinchi deploy tugagach, URL odatda `https://<GitHub-username>.github.io/<repository-name>/` ko‘rinishida bo‘ladi.

Lokal tekshirish uchun repository ichida:

```bash
python3 -m http.server 8000
```

So‘ng `http://localhost:8000` manzilini oching. `file://` orqali to‘g‘ridan-to‘g‘ri ochmang: brauzer JSON fayllarini yuklashni cheklashi mumkin.

## Telegram Mini App URL

GitHub Pages URL’ni Telegram bot sozlamalaridagi Mini App / Web App URL maydoniga kiriting. Deploy tugagandan so‘ng URL brauzerda ochilishini tekshiring. Telegram Web App SDK’ga bog‘lanish yo‘q — ilova Telegram’dan tashqarida ham ishlayveradi.

## Testlar va mavzularni qo‘shish

Savollar `data/questions.json` ichida. Har bir fan `id`, `title`, `subtitle`, `icon`, `color`, `difficulty`, `xp` va `modules` maydonlariga ega. Har bir savol quyidagi shaklda bo‘ladi:

```json
{
  "id": "unique-question-id",
  "question": "Savol matni?",
  "options": ["Birinchi javob", "Ikkinchi javob", "Uchinchi javob", "To‘rtinchi javob"],
  "answer": 0,
  "explanation": "To‘g‘ri javobning qisqa izohi."
}
```

`answer` — `options` massivining 0 dan boshlanuvchi indeksi. Market orqali sotiladigan fan uchun `locked: true` va `price` qiymatlarini qo‘shing; xaridlar demo balansidan yechiladi. Interfeys tarjimalari `data/i18n.json` faylida.

## Ma’lumotlar va sozlamalar

- Profil, til, mavzu, shrift, kundalik maqsad, javoblar, sevimlilar, balans va progress `localStorage`’ga yoziladi.
- “Meniki” bo‘limidan ilova ma’lumotlarini JSON qilib eksport yoki import qilish mumkin.
- Har to‘g‘ri javob XP va demo balans qo‘shadi; test vaqtida Wake Lock va Fullscreen brauzer imkoniyati bo‘lsa ishlaydi.
- Ma’lumotlar serverga yuborilmaydi. Brauzer ma’lumotlarini tozalash mahalliy progressni ham o‘chiradi.

## GitHub Pages deploy

`.github/workflows/deploy.yml` `main` branch’ga push bo‘lganda statik fayllarni Pages’ga chiqaradi. GitHub repository sozlamalarida Pages source sifatida **GitHub Actions** tanlangan bo‘lishi kerak. Build bosqichi yo‘q — HTML, CSS, JS va JSON bevosita deploy qilinadi.
