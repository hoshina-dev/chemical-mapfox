# Wilgoć cakowita-Wtr

This synthetic workbook fixture follows the worksheet's columns A–O and rows 1–6. All sample data is invented for QA. These are the corresponding Excel formulas:

| Cells  | Formula for the first row or first pair |
| ------ | --------------------------------------- |
| F3:F6  | `=D3+E3`                                |
| I3:I6  | `=ROUND((F3-H3)/(F3-D3)*100,1)`         |
| J3, J5 | `=IF(ABS(I3-I4)<=0.3,"OK","Powtórz")`   |
| K3, K5 | `=ROUND(AVERAGE(I3:I4),1)`              |

Row 14 describes Wtr as (m2 − m3)/(m2 − m1) × 100, where columns D, F and H are m1, m2 and m3. The worksheet asks the analyst to cross out the unused standard.
