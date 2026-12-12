// Bootstrap 4.6 (the version planetterp.com uses) with its jQuery dependency.
// Importing this registers Bootstrap's data-api (data-toggle="modal", etc.) and
// the jQuery plugins ($(el).modal("show"), .tab, .tooltip). Bootstrap's events
// (shown.bs.modal, shown.bs.tab, ...) are jQuery events: listen with $(el).on.
import $ from "jquery";
import "bootstrap";

export default $;
