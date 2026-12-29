using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Folego.Infra.Migrations
{
    /// <inheritdoc />
    public partial class Fase2Cartoes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "importacao_id",
                table: "series",
                type: "char(36)",
                nullable: true,
                collation: "ascii_general_ci");

            migrationBuilder.AddColumn<Guid>(
                name: "cartao_id",
                table: "lancamentos",
                type: "char(36)",
                nullable: true,
                collation: "ascii_general_ci");

            migrationBuilder.AddColumn<Guid>(
                name: "importacao_id",
                table: "lancamentos",
                type: "char(36)",
                nullable: true,
                collation: "ascii_general_ci");

            migrationBuilder.CreateTable(
                name: "importacoes",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    arquivo_nome = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    arquivo_hash = table.Column<string>(type: "varchar(64)", maxLength: 64, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    importada_em = table.Column<DateOnly>(type: "date", nullable: false),
                    itens = table.Column<int>(type: "int", nullable: false),
                    usuario_id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    criado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    atualizado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    excluido_em = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    seq_sync = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_importacoes", x => x.id);
                    table.ForeignKey(
                        name: "FK_importacoes_usuarios_usuario_id",
                        column: x => x.usuario_id,
                        principalTable: "usuarios",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "cartoes",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    nome = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    cor = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    dia_fechamento = table.Column<int>(type: "int", nullable: false),
                    dia_vencimento = table.Column<int>(type: "int", nullable: false),
                    limite = table.Column<decimal>(type: "decimal(14,2)", precision: 14, scale: 2, nullable: false),
                    conta_id = table.Column<Guid>(type: "char(36)", nullable: true, collation: "ascii_general_ci"),
                    arquivado = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    importacao_id = table.Column<Guid>(type: "char(36)", nullable: true, collation: "ascii_general_ci"),
                    usuario_id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    criado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    atualizado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    excluido_em = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    seq_sync = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_cartoes", x => x.id);
                    table.ForeignKey(
                        name: "FK_cartoes_contas_conta_id",
                        column: x => x.conta_id,
                        principalTable: "contas",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_cartoes_importacoes_importacao_id",
                        column: x => x.importacao_id,
                        principalTable: "importacoes",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_cartoes_usuarios_usuario_id",
                        column: x => x.usuario_id,
                        principalTable: "usuarios",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "compras",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    cartao_id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    descricao = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    data = table.Column<DateOnly>(type: "date", nullable: false),
                    valor_total = table.Column<decimal>(type: "decimal(14,2)", precision: 14, scale: 2, nullable: false),
                    parcelas = table.Column<int>(type: "int", nullable: false),
                    parcela_inicial = table.Column<int>(type: "int", nullable: false),
                    primeira_fatura = table.Column<DateOnly>(type: "date", nullable: false),
                    categoria_id = table.Column<Guid>(type: "char(36)", nullable: true, collation: "ascii_general_ci"),
                    usuario_id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    criado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    atualizado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    excluido_em = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    seq_sync = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_compras", x => x.id);
                    table.ForeignKey(
                        name: "FK_compras_cartoes_cartao_id",
                        column: x => x.cartao_id,
                        principalTable: "cartoes",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_compras_categorias_categoria_id",
                        column: x => x.categoria_id,
                        principalTable: "categorias",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_compras_usuarios_usuario_id",
                        column: x => x.usuario_id,
                        principalTable: "usuarios",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_series_importacao_id",
                table: "series",
                column: "importacao_id");

            migrationBuilder.CreateIndex(
                name: "IX_lancamentos_cartao_id",
                table: "lancamentos",
                column: "cartao_id");

            migrationBuilder.CreateIndex(
                name: "IX_lancamentos_importacao_id",
                table: "lancamentos",
                column: "importacao_id");

            migrationBuilder.CreateIndex(
                name: "IX_cartoes_conta_id",
                table: "cartoes",
                column: "conta_id");

            migrationBuilder.CreateIndex(
                name: "IX_cartoes_importacao_id",
                table: "cartoes",
                column: "importacao_id");

            migrationBuilder.CreateIndex(
                name: "IX_cartoes_usuario_id_seq_sync",
                table: "cartoes",
                columns: new[] { "usuario_id", "seq_sync" });

            migrationBuilder.CreateIndex(
                name: "IX_compras_cartao_id",
                table: "compras",
                column: "cartao_id");

            migrationBuilder.CreateIndex(
                name: "IX_compras_categoria_id",
                table: "compras",
                column: "categoria_id");

            migrationBuilder.CreateIndex(
                name: "IX_compras_usuario_id_seq_sync",
                table: "compras",
                columns: new[] { "usuario_id", "seq_sync" });

            migrationBuilder.CreateIndex(
                name: "IX_importacoes_usuario_id_seq_sync",
                table: "importacoes",
                columns: new[] { "usuario_id", "seq_sync" });

            migrationBuilder.AddForeignKey(
                name: "FK_lancamentos_cartoes_cartao_id",
                table: "lancamentos",
                column: "cartao_id",
                principalTable: "cartoes",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_lancamentos_importacoes_importacao_id",
                table: "lancamentos",
                column: "importacao_id",
                principalTable: "importacoes",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_series_importacoes_importacao_id",
                table: "series",
                column: "importacao_id",
                principalTable: "importacoes",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_lancamentos_cartoes_cartao_id",
                table: "lancamentos");

            migrationBuilder.DropForeignKey(
                name: "FK_lancamentos_importacoes_importacao_id",
                table: "lancamentos");

            migrationBuilder.DropForeignKey(
                name: "FK_series_importacoes_importacao_id",
                table: "series");

            migrationBuilder.DropTable(
                name: "compras");

            migrationBuilder.DropTable(
                name: "cartoes");

            migrationBuilder.DropTable(
                name: "importacoes");

            migrationBuilder.DropIndex(
                name: "IX_series_importacao_id",
                table: "series");

            migrationBuilder.DropIndex(
                name: "IX_lancamentos_cartao_id",
                table: "lancamentos");

            migrationBuilder.DropIndex(
                name: "IX_lancamentos_importacao_id",
                table: "lancamentos");

            migrationBuilder.DropColumn(
                name: "importacao_id",
                table: "series");

            migrationBuilder.DropColumn(
                name: "cartao_id",
                table: "lancamentos");

            migrationBuilder.DropColumn(
                name: "importacao_id",
                table: "lancamentos");
        }
    }
}
