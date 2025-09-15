import { useState, useEffect } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useSubmit, useNavigation, useActionData } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  BlockStack,
  Button,
  Banner,
  ProgressBar,
  Text,
  Divider,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";

// Loader se elimina, ya no necesitamos cargar datos para esta página
export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return json({});
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const formAction = formData.get("action");

  if (formAction === "processAll") {
    try {
      let allProducts = [];
      let hasNextPage = true;
      let cursor = null;

      while (hasNextPage) {
        const response = await admin.graphql(
          `#graphql
            query getAllProductsForProcessing($cursor: String) {
              products(first: 50, after: $cursor) {
                edges {
                  node {
                    id
                    title
                    media(first: 20) {
                      edges {
                        node {
                          ... on MediaImage {
                            id
                            alt
                          }
                        }
                      }
                    }
                  }
                }
                pageInfo {
                  hasNextPage
                  endCursor
                }
              }
            }`,
          { variables: { cursor } }
        );

        const responseJson = await response.json();
        allProducts.push(...responseJson.data.products.edges);
        hasNextPage = responseJson.data.products.pageInfo.hasNextPage;
        cursor = responseJson.data.products.pageInfo.endCursor;
      }

      let processedProducts = 0;
      let processedImages = 0;
      let errors = [];

      for (const productEdge of allProducts) {
        const product = productEdge.node;
        const images = product.media.edges || [];
        if (images.length === 0) {
            processedProducts++;
            continue;
        };

        try {
          const updates = images
            .filter((img: any) => !img.node.alt || img.node.alt.trim() === "")
            .map((img: any) => ({ id: img.node.id, alt: product.title }));

          if (updates.length > 0) {
            const updateResponse = await admin.graphql(
              `#graphql
                mutation fileUpdate($files: [FileUpdateInput!]!) {
                  fileUpdate(files: $files) {
                    files { id, alt }
                    userErrors { field, message }
                  }
                }`,
              { variables: { files: updates } }
            );

            const updateResult = await updateResponse.json();
            
            if (updateResult.data?.fileUpdate?.userErrors?.length > 0) {
              errors.push({ product: product.title, error: updateResult.data.fileUpdate.userErrors[0].message });
            } else {
              processedImages += updates.length;
            }
          }
          processedProducts++;
          await new Promise(resolve => setTimeout(resolve, 200));
        } catch (error) {
          errors.push({ product: product.title, error: error instanceof Error ? error.message : "Error desconocido" });
        }
      }

      return json({
        success: true,
        processedProducts,
        processedImages,
        errors: errors.slice(0, 10),
        totalErrors: errors.length,
      });

    } catch (error) {
      return json({ success: false, error: error instanceof Error ? error.message : "Error desconocido" });
    }
  }
  return json({ success: false, error: "Acción no válida" });
};

export default function BulkImageSEOPage() {
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isProcessing = navigation.state === "submitting";

  const [showResults, setShowResults] = useState(false);

  useEffect(() => {
    if (actionData) {
      setShowResults(true);
    }
  }, [actionData]);

  const handleProcessAll = () => {
    const confirmationMessage = `
Esto analizará TODA tu tienda y actualizará las imágenes sin texto alternativo.

El proceso puede tardar varios minutos y NO DEBE SER INTERRUMPIDO.

Por favor, no cierres esta página hasta que veas el mensaje de "Procesamiento completado".

¿Estás seguro de que quieres iniciar?
    `;
    if (confirm(confirmationMessage)) {
      const formData = new FormData();
      formData.append("action", "processAll");
      submit(formData, { method: "post" });
    }
  };

  return (
    <Page title="Automatización de Alt Text">
      <Layout>
        {showResults && actionData && (
          <Layout.Section>
            {actionData.success ? (
              <Banner status="success" title="Procesamiento completado">
                <p>
                  • {actionData.processedProducts} productos revisados en total.
                  <br />
                  • {actionData.processedImages} imágenes actualizadas.
                  {actionData.totalErrors > 0 && (
                    <>
                      <br />
                      • ⚠️ {actionData.totalErrors} errores encontrados.
                    </>
                  )}
                </p>
              </Banner>
            ) : (
              <Banner status="critical" title="Error en el procesamiento">
                <p>{actionData.error}</p>
              </Banner>
            )}
          </Layout.Section>
        )}

        <Layout.Section>
          <Card>
            <BlockStack gap="500">
              <Text variant="headingXl" as="h2" alignment="center">
                Optimiza el SEO de tus imágenes con un solo clic
              </Text>
              <Text variant="bodyLg" as="p" alignment="center" tone="subdued">
                Nuestra app analizará toda tu tienda y asignará automáticamente el nombre de cada producto como texto alternativo (alt text) a todas sus imágenes.
              </Text>
              <Divider />
              <BlockStack gap="200">
                <Button 
                  onClick={handleProcessAll}
                  size="large"
                  variant="primary"
                  fullWidth
                  loading={isProcessing}
                  disabled={isProcessing}
                >
                  Iniciar Proceso de Optimización
                </Button>
                {isProcessing && (
                  <>
                    <ProgressBar progress={50} animated />
                    <Text variant="bodySm" as="p" alignment="center">
                      Procesando... Esto puede tardar varios minutos.
                    </Text>
                  </>
                )}
              </BlockStack>
            </BlockStack>
          </Card>
        </Layout.Section>

        {showResults && actionData?.errors && actionData.errors.length > 0 && (
          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Detalle de Errores</Text>
                {actionData.errors.map((error: any, index: number) => (
                  <Banner key={index} status="critical">
                    <p><strong>{error.product}:</strong> {error.error}</p>
                  </Banner>
                ))}
                {actionData.totalErrors > 10 && (
                  <Text variant="bodySm" as="p">... y {actionData.totalErrors - 10} errores más.</Text>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        )}
      </Layout>
    </Page>
  );
}