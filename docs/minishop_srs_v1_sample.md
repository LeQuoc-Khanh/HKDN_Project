# MiniShop API Lab — Software Requirements Specification (SRS v1.0)

## 1. Shared API Contract
- **API-01:** JSON camelCase schemas, server-generated UUIDs, ISO 8601 UTC timestamps. Resource creation returns HTTP 201 and a `Location` header pointing to the created resource.
- **API-02:** Strict input validation on required fields, types, limits, and unexpected fields (`additionalProperties: false`). Malformed UUIDs, missing/extra fields, or invalid values return `422` with `error.code = VALIDATION_ERROR` and `error.details`. Rejected requests leave persisted business data intact.
- **API-03:** Standard error envelope `{"error":{"code","message","details":[]}}`. Valid UUID with no match returns `404` with resource-specific code (`PRODUCT_NOT_FOUND`, `CUSTOMER_NOT_FOUND`, `CART_NOT_FOUND`, `ORDER_NOT_FOUND`). Conflicts return `409` (`EMAIL_ALREADY_EXISTS`, `CART_ALREADY_CHECKED_OUT`, `CART_EMPTY`, `ORDER_ALREADY_CANCELLED`). Unexpected errors return `500 INTERNAL_ERROR` with `X-Request-ID`.
- **API-04:** Runtime `/openapi.json` describes exactly 10 business operations (Products, Customers, Carts, Orders). Health endpoints (`/health/live`, `/health/ready`) are outside the OpenAPI contract.

## 2. Functional Requirements
- **FR-01 (`GET /api/v1/products` · listProducts):** Omit `sku` returns 200 full catalog sorted ascending by SKU. Supplying `sku` trims & uppercases before exact match (1–40 chars, no NUL). Non-matching valid SKU returns `200 {"items":[],"total":0}`. Empty after trim, >40 chars, or NUL returns `422`.
- **FR-02 (`GET /api/v1/products/{productId}` · getProduct):** Valid existing UUID returns 200 Product. Unknown valid UUID returns `404 PRODUCT_NOT_FOUND`. Malformed UUID returns `422`.
- **FR-03 (`POST /api/v1/customers` · createCustomer):** Exactly 2 required fields `name` (1–100 chars after trim, no NUL) and `email` (normalized lowercase, valid email <=254 chars, no display name). Returns `201` + `Location`. Duplicate email after normalization returns `409 EMAIL_ALREADY_EXISTS`. Invalid body returns `422`.
- **FR-04 (`GET /api/v1/customers/{customerId}` · getCustomer):** Existing UUID returns 200 Customer. Unknown valid UUID returns `404 CUSTOMER_NOT_FOUND`. Malformed UUID returns `422`.
- **FR-05 (`POST /api/v1/carts` · createCart):** Required `customerId` UUID. Creates `OPEN` cart with `items=[]`, `totalAmount=0`, `currency=VND`, returns `201` + `Location`. Missing customer returns `404 CUSTOMER_NOT_FOUND`. Invalid body returns `422`.
- **FR-06 (`GET /api/v1/carts/{cartId}` · getCart):** Returns 200 Cart for OPEN or CHECKED_OUT cart. Unknown UUID returns `404 CART_NOT_FOUND`. Malformed UUID returns `422`.
- **FR-07 (`PUT /api/v1/carts/{cartId}/items/{productId}` · setCartItem):** Required `quantity` strict integer 1..99. Sets absolute quantity idempotently on OPEN cart. Error precedence: `422 VALIDATION_ERROR` (D01) > `404 CART_NOT_FOUND` (D02) > `409 CART_ALREADY_CHECKED_OUT` (D03) > `404 PRODUCT_NOT_FOUND` (D04) > `200 Cart` (D05).
- **FR-08 (`POST /api/v1/orders` · createOrder):** Required `cartId` UUID. Checks out nonempty OPEN cart, creates `PLACED` order with `cancelledAt=null`, snapshots items & total, moves cart to `CHECKED_OUT`, returns `201` + `Location`. Empty cart returns `409 CART_EMPTY` (D06); checked-out cart returns `409 CART_ALREADY_CHECKED_OUT` (D03); missing cart returns `404 CART_NOT_FOUND` (D02).
- **FR-09 (`GET /api/v1/orders/{orderId}` · getOrder):** Returns 200 Order with checkout snapshot. Unknown UUID returns `404 ORDER_NOT_FOUND`. Malformed UUID returns `422`.
- **FR-10 (`POST /api/v1/orders/{orderId}/cancel` · cancelOrder):** Cancels `PLACED` order -> `200` with `status=CANCELLED`, non-null UTC `cancelledAt`, preserving items/total and keeping cart `CHECKED_OUT`. Already cancelled returns `409 ORDER_ALREADY_CANCELLED` (D09); missing order returns `404 ORDER_NOT_FOUND` (D08).

## 3. Data Consistency & Concurrency
- **DATA-01:** Server calculates `lineTotal = quantity * unitPrice` and `totalAmount = sum(lineTotal)` in integer VND. Supplying extra `totalAmount` in `POST /orders` returns `422`.
- **DATA-02:** Cart item preserves unit price captured when first added; Order preserves checkout snapshot even if catalog prices later change.
- **TX-01..TX-05:** Atomic checkout transaction; concurrent duplicate email creation, concurrent cart checkout, concurrent order cancel, and racing PUT vs checkout must preserve consistency (exactly one succeeds, competing call gets `409`).
- **OPS-02:** Operational health endpoints `GET /health/live` (`200 {"status":"ok"}`) and `GET /health/ready` (`200 {"status":"ready"}` / `503 {"status":"unavailable"}`) exist outside the OpenAPI contract.
