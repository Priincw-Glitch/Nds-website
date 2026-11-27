# Master Data Wilayah

Sumber data: [cahyadsn/wilayah](https://github.com/cahyadsn/wilayah), berkas
`db/wilayah.sql`, data Kepmendagri No. 300.2.2-2430 Tahun 2025. Tanggal data
terakhir pada berkas sumber: 13 Februari 2026.

Jumlah yang diimpor: 38 provinsi, 514 kabupaten/kota, 7.285 kecamatan, 83.762
desa/kelurahan (8.496 kelurahan dan 75.266 desa).

Lisensi dataset: MIT License, Copyright (c) 2017-2025 Cahya DSN.

```text
MIT License

Copyright (c) 2017-2025 Cahya DSN

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Impor ulang:

```bash
php artisan regions:import --dry-run
php artisan regions:import
php artisan regions:map-coverages
php artisan regions:map-coverages --apply
```

Laporan impor dan pemetaan ditulis ke `storage/app/reports/`.
