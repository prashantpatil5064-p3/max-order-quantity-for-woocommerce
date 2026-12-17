=== Max Order Quantity for WooCommerce ===
Contributors: Prashant PAtil
Tags: woocommerce, quantity, limit, cart, wholesale
Requires at least: 6.0
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.0.48
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Set a maximum order quantity per product variation in WooCommerce and turn larger requests into wholesale leads.

== Description ==

Max Order Quantity for WooCommerce stops customers from ordering more than a set number of units of any product or variation, and invites them to request wholesale pricing instead.

**Features**

* Set one maximum quantity (default 200) that applies separately to each product variation.
* The limit is enforced on product pages, shop listings, the cart and the checkout, including AJAX add-to-cart.
* Only whole-number quantities are accepted, and a quantity of 0 is blocked with a clear message.
* When a customer goes over the limit, they see a friendly wholesale message with a short form for their email and phone number.
* Each request is emailed to an address you choose and saved under WooCommerce > Wholesale Inquiries, where you can search, export to CSV and delete entries.
* Customise the unit label (boxes, units, packs) and the wholesale phone number shown to customers.

This plugin requires WooCommerce.

== Installation ==

1. In your WordPress admin, go to Plugins > Add New and search for "Max Order Quantity for WooCommerce".
2. Click Install Now, then Activate. WooCommerce must be active.
3. Go to WooCommerce > Max Qty Limit and set the maximum quantity, unit label, wholesale phone and notification email.

You can also upload the plugin zip under Plugins > Add New > Upload Plugin.

== Frequently Asked Questions ==

= Does the limit apply to the whole cart or to each product? =

It applies to each product, or to each variation of a variable product, separately.

= How do I change the limit? =

Go to WooCommerce > Max Qty Limit and change "Maximum Quantity Per Option".

= Where do wholesale requests go? =

They are emailed to the address set under WooCommerce > Max Qty Limit (the site admin email by default) and listed under WooCommerce > Wholesale Inquiries.

= Is the wholesale phone number required? =

No. If you leave it blank, the message simply asks customers to share their email and phone number.

== Privacy ==

When a visitor submits the wholesale request form, the plugin stores their email address, phone number, requested quantity and the page they were on in your site's database, and emails the same details to the store owner. The plugin does not send this data to any third party. It supports the WordPress personal data export and erase tools, and all stored data is removed when the plugin is deleted.

== Changelog ==

= 1.0.48 =
* Renamed the plugin to "Max Order Quantity for WooCommerce".
* Styles and scripts now load from separate files instead of inline code.
* The wholesale phone number is now empty by default and optional.
* Added privacy policy text and WordPress personal data export and erase support.
* Added uninstall cleanup and a cap of 500 stored inquiries.

= 1.0.47 =
* Fix: Qty = 0 notice on multi-row variation tables now appears on the row the customer set to 0.
* Fix: Qty = 0 notice no longer disappears after clicking Add to Cart on freshly loaded product pages.

== Upgrade Notice ==

= 1.0.48 =
Renamed plugin and moved scripts and styles into separate files. Re-check your wholesale phone number under WooCommerce > Max Qty Limit.
