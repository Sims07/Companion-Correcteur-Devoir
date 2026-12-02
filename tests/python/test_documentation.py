"""Focused tests for the documentation gate."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from check_documentation import check, SECTIONS, anchors


class DocumentationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.files = []
        self.write("docs/README.md", "[ADR](adr/README.md)\n")
        self.write("docs/architecture.md", "# Où ajouter un test\n")
        self.write("docs/adr/README.md", "[ADR](0001-test.md)\n")
        self.write("docs/adr/0000-template.md", "# Modèle\n")
        self.adr = "# ADR-0001 — Test\n\n" + "\n\n".join(
            "## " + section + "\n\n" + ("- Statut : Accepté\n- Date : 2026-12-02" if section == "Métadonnées" else "Contenu")
            for section in SECTIONS)
        self.write("docs/adr/0001-test.md", self.adr)

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        if name not in self.files:
            self.files.append(name)

    def errors(self):
        return "\n".join(check(self.root, self.files))

    def test_valid(self):
        self.assertEqual(self.errors(), "")

    def test_links_and_anchors(self):
        self.write("docs/README.md", "[ok](architecture.md#où-ajouter-un-test)\n[bad](architecture.md#missing)\n[bad](missing.md)\n")
        self.assertIn("ancre absente", self.errors())
        self.assertIn("lien absent", self.errors())
        self.assertNotIn("où-ajouter-un-test", self.errors())

    def test_examples_and_external_links_ignored(self):
        self.write("docs/README.md", "~~~markdown\n[example](missing.md)\n~~~\n[web](https://example.org)\n")
        self.assertEqual(self.errors(), "")

    def test_self_and_repository_root_links(self):
        self.write("docs/README.md", "[Cette page]( )\n[Racine](../)\n")
        self.assertEqual(self.errors(), "")

    def test_duplicate_anchor(self):
        self.assertEqual(anchors("# Même titre\n## Même titre"), {"même-titre", "même-titre-1"})

    def test_adr_sections_status_index(self):
        self.write("docs/adr/0001-test.md", self.adr.replace("## Décision", "## Autre").replace("Accepté", "Inconnu"))
        self.write("docs/adr/README.md", "# Index\n")
        errors = self.errors()
        for message in ("section obligatoire", "statut ADR invalide", "ADR absent de l’index"):
            self.assertIn(message, errors)

    def test_duplicate_number(self):
        self.write("docs/adr/0001-other.md", self.adr)
        self.assertIn("numéro ADR dupliqué", self.errors())

    def test_root_document_classification(self):
        self.write("docs/misc.md", "# Divers")
        self.assertIn("classer le document", self.errors())


if __name__ == "__main__":
    unittest.main()
