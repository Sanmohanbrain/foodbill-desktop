'use strict';
/** A short receipt with a frame: when both side lines are on the paper, the width is right. */
const testPage = (kind, width) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: ${width}mm auto; margin: 0; }
body { font-family: 'Courier New', monospace; font-size: 12px; color: #000; }
.box { border: 2px solid #000; padding: 6px; text-align: center; } b { font-size: 16px; } .r { display: flex; justify-content: space-between; }
</style></head><body><div class="box"><b>FoodBill</b><br>${kind === 'kot' ? 'KOT printer' : 'Bill printer'} test<br>${width} mm paper
<div class="r"><span>Left</span><span>₹ 100.00</span><span>Right</span></div>
You should see the whole box, with a line on each side.</div></body></html>`;

module.exports = { testPage };
