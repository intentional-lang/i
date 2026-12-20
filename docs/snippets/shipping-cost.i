object shipping-cost
  is what a customer pays to have the cart delivered
  value free-shipping-from 50 in src/shipping.js
  value shipping-fee 4.90 in src/shipping.js
  decision 2026-12-20 owner: open, which currency free-shipping-from and shipping-fee are in
    answer: euros
  code shop:src/shipping.js shippingCost

  behaviour ships-free-from-the-threshold
    when the customer's cart totals free-shipping-from or more
    then the customer pays no shipping
    because a free delivery makes the customer add one more item
    proof test test/shipping.test.js "a cart of 50 ships free"
    state merged shop@7166d53 2026-12-20
    origin session claude e815f265 2026-12-20
