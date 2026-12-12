// GET /api: API documentation. The spec is served from public/static/openapi.yaml.
import type { APIRoute } from "astro";

const DOCS_HTML = `

<!DOCTYPE html>
<html>
  <head>
    <title>API v1 | PlanetTerp</title>
    <meta charset="utf-8"/>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link href="https://fonts.googleapis.com/css?family=Montserrat:300,400,700|Roboto:300,400,700" rel="stylesheet">

    <style>
      body {
        margin: 0;
        padding: 0;
      }
    </style>
  </head>
  <body>
    <redoc spec-url='/static/openapi.yaml'></redoc>
    <script src="https://cdn.jsdelivr.net/npm/redoc@v2.0.0/bundles/redoc.standalone.js"> </script>
  </body>
</html>
`;

export const GET: APIRoute = () =>
  new Response(DOCS_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
